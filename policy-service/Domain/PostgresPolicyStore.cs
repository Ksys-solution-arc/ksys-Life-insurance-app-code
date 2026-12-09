using System.Text.Json;
using Npgsql;
using NpgsqlTypes;

namespace Ksys.Policies.Domain;

/// <summary>Keeps policies in policy_db. Nominees are stored as a JSONB array.</summary>
public class PostgresPolicyStore : IPolicyStore
{
    private const string Schema = """
        CREATE SEQUENCE IF NOT EXISTS policy_seq START 500001;
        CREATE TABLE IF NOT EXISTS policies (
            id                TEXT PRIMARY KEY,
            customer_id       TEXT NOT NULL,
            product_type      TEXT NOT NULL,
            sum_assured       NUMERIC(14, 2) NOT NULL,
            term_years        INT NOT NULL,
            premium_amount    NUMERIC(14, 2) NOT NULL,
            premium_frequency TEXT NOT NULL,
            nominees          JSONB NOT NULL DEFAULT '[]',
            status            TEXT NOT NULL,
            commencement_date DATE,
            maturity_date     DATE,
            created_at        TIMESTAMPTZ NOT NULL,
            updated_at        TIMESTAMPTZ NOT NULL
        );
        CREATE INDEX IF NOT EXISTS policies_customer_id_idx ON policies (customer_id);
        """;

    private const string Columns = """
        id, customer_id, product_type, sum_assured, term_years, premium_amount, premium_frequency,
        nominees::text, status, commencement_date, maturity_date, created_at, updated_at
        """;

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private readonly NpgsqlDataSource _db;

    public PostgresPolicyStore(string connectionString)
    {
        _db = NpgsqlDataSource.Create(connectionString);
        for (var attempt = 1; ; attempt++)
        {
            try
            {
                using var cmd = _db.CreateCommand(Schema);
                cmd.ExecuteNonQuery();
                return;
            }
            catch (NpgsqlException) when (attempt < 30)
            {
                Thread.Sleep(1000); // database container still starting
            }
        }
    }

    public Policy Issue(IssuePolicyRequest r)
    {
        using var seq = _db.CreateCommand("SELECT nextval('policy_seq')");
        var policy = PolicyRules.NewPolicy($"POL-{(long)seq.ExecuteScalar()!}", r);

        using var cmd = _db.CreateCommand("""
            INSERT INTO policies (id, customer_id, product_type, sum_assured, term_years, premium_amount,
                                  premium_frequency, nominees, status, commencement_date, maturity_date,
                                  created_at, updated_at)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
            """);
        AddPolicyParameters(cmd, policy);
        cmd.ExecuteNonQuery();
        return policy;
    }

    public IEnumerable<Policy> List(string? customerId)
    {
        using var cmd = _db.CreateCommand(
            $"SELECT {Columns} FROM policies WHERE $1::text IS NULL OR customer_id = $1 ORDER BY created_at");
        cmd.Parameters.Add(new NpgsqlParameter { Value = (object?)customerId ?? DBNull.Value, NpgsqlDbType = NpgsqlDbType.Text });
        using var reader = cmd.ExecuteReader();
        var list = new List<Policy>();
        while (reader.Read()) list.Add(Read(reader));
        return list;
    }

    public Policy? Find(string id)
    {
        using var cmd = _db.CreateCommand($"SELECT {Columns} FROM policies WHERE id = $1");
        cmd.Parameters.Add(new NpgsqlParameter { Value = id });
        using var reader = cmd.ExecuteReader();
        return reader.Read() ? Read(reader) : null;
    }

    public Policy Transition(string id, string action)
    {
        using var conn = _db.OpenConnection();
        using var tx = conn.BeginTransaction();

        Policy current;
        using (var select = new NpgsqlCommand($"SELECT {Columns} FROM policies WHERE id = $1 FOR UPDATE", conn, tx))
        {
            select.Parameters.Add(new NpgsqlParameter { Value = id });
            using var reader = select.ExecuteReader();
            if (!reader.Read()) throw new KeyNotFoundException($"Policy {id} not found");
            current = Read(reader);
        }

        var updated = PolicyRules.Apply(current, action); // throws -> transaction rolls back on dispose

        using (var update = new NpgsqlCommand("""
            UPDATE policies SET status = $2, commencement_date = $3, maturity_date = $4, updated_at = $5
            WHERE id = $1
            """, conn, tx))
        {
            update.Parameters.Add(new NpgsqlParameter { Value = id });
            update.Parameters.Add(new NpgsqlParameter { Value = updated.Status.ToString() });
            update.Parameters.Add(new NpgsqlParameter { Value = (object?)updated.CommencementDate ?? DBNull.Value, NpgsqlDbType = NpgsqlDbType.Date });
            update.Parameters.Add(new NpgsqlParameter { Value = (object?)updated.MaturityDate ?? DBNull.Value, NpgsqlDbType = NpgsqlDbType.Date });
            update.Parameters.Add(new NpgsqlParameter { Value = updated.UpdatedAt });
            update.ExecuteNonQuery();
        }
        tx.Commit();
        return updated;
    }

    private static void AddPolicyParameters(NpgsqlCommand cmd, Policy p)
    {
        cmd.Parameters.Add(new NpgsqlParameter { Value = p.Id });
        cmd.Parameters.Add(new NpgsqlParameter { Value = p.CustomerId });
        cmd.Parameters.Add(new NpgsqlParameter { Value = p.ProductType.ToString() });
        cmd.Parameters.Add(new NpgsqlParameter { Value = p.SumAssured });
        cmd.Parameters.Add(new NpgsqlParameter { Value = p.TermYears });
        cmd.Parameters.Add(new NpgsqlParameter { Value = p.PremiumAmount });
        cmd.Parameters.Add(new NpgsqlParameter { Value = p.PremiumFrequency.ToString() });
        cmd.Parameters.Add(new NpgsqlParameter { Value = JsonSerializer.Serialize(p.Nominees, Json), NpgsqlDbType = NpgsqlDbType.Jsonb });
        cmd.Parameters.Add(new NpgsqlParameter { Value = p.Status.ToString() });
        cmd.Parameters.Add(new NpgsqlParameter { Value = (object?)p.CommencementDate ?? DBNull.Value, NpgsqlDbType = NpgsqlDbType.Date });
        cmd.Parameters.Add(new NpgsqlParameter { Value = (object?)p.MaturityDate ?? DBNull.Value, NpgsqlDbType = NpgsqlDbType.Date });
        cmd.Parameters.Add(new NpgsqlParameter { Value = p.CreatedAt });
        cmd.Parameters.Add(new NpgsqlParameter { Value = p.UpdatedAt });
    }

    private static Policy Read(NpgsqlDataReader r) => new(
        Id: r.GetString(0),
        CustomerId: r.GetString(1),
        ProductType: Enum.Parse<ProductType>(r.GetString(2)),
        SumAssured: r.GetDecimal(3),
        TermYears: r.GetInt32(4),
        PremiumAmount: r.GetDecimal(5),
        PremiumFrequency: Enum.Parse<PremiumFrequency>(r.GetString(6)),
        Nominees: JsonSerializer.Deserialize<List<Nominee>>(r.GetString(7), Json) ?? new List<Nominee>(),
        Status: Enum.Parse<PolicyStatus>(r.GetString(8)),
        CommencementDate: r.IsDBNull(9) ? null : r.GetFieldValue<DateOnly>(9),
        MaturityDate: r.IsDBNull(10) ? null : r.GetFieldValue<DateOnly>(10),
        CreatedAt: r.GetFieldValue<DateTimeOffset>(11),
        UpdatedAt: r.GetFieldValue<DateTimeOffset>(12));
}
