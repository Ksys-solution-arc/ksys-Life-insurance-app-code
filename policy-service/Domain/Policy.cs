namespace Ksys.Policies.Domain;

public enum ProductType { TermLife, WholeLife, Endowment, Ulip }

public enum PolicyStatus { Proposed, Active, Lapsed, Surrendered, Matured, Cancelled }

public enum PremiumFrequency { Monthly, Quarterly, HalfYearly, Yearly }

public record Nominee(string Name, string Relationship, int SharePercent);

public record IssuePolicyRequest(
    string CustomerId,
    ProductType ProductType,
    decimal SumAssured,
    int TermYears,
    decimal PremiumAmount,
    PremiumFrequency PremiumFrequency,
    List<Nominee>? Nominees)
{
    public List<string> Validate()
    {
        var errors = new List<string>();
        if (string.IsNullOrWhiteSpace(CustomerId)) errors.Add("customerId is required");
        if (SumAssured < 100_000) errors.Add("sumAssured must be at least 100000");
        if (TermYears is < 5 or > 40) errors.Add("termYears must be between 5 and 40");
        if (PremiumAmount <= 0) errors.Add("premiumAmount must be positive");
        if (Nominees is { Count: > 0 } && Nominees.Sum(n => n.SharePercent) != 100)
            errors.Add("nominee shares must add up to 100");
        return errors;
    }
}

public record Policy(
    string Id,
    string CustomerId,
    ProductType ProductType,
    decimal SumAssured,
    int TermYears,
    decimal PremiumAmount,
    PremiumFrequency PremiumFrequency,
    IReadOnlyList<Nominee> Nominees,
    PolicyStatus Status,
    DateOnly? CommencementDate,
    DateOnly? MaturityDate,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt);
