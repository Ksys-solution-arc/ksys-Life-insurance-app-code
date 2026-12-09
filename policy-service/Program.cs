using System.Text.Json.Serialization;
using Ksys.Policies.Domain;

var builder = WebApplication.CreateBuilder(args);
builder.WebHost.UseUrls("http://0.0.0.0:8082");
builder.Services.ConfigureHttpJsonOptions(o =>
    o.SerializerOptions.Converters.Add(new JsonStringEnumConverter()));
// policy_db when ConnectionStrings:PolicyDb is set (Docker sets ConnectionStrings__PolicyDb),
// otherwise in memory for quick local runs.
var policyDb = builder.Configuration.GetConnectionString("PolicyDb");
if (string.IsNullOrWhiteSpace(policyDb))
{
    builder.Services.AddSingleton<IPolicyStore, InMemoryPolicyStore>();
    Console.WriteLine("storage: in-memory (set ConnectionStrings__PolicyDb to use PostgreSQL)");
}
else
{
    builder.Services.AddSingleton<IPolicyStore>(_ => new PostgresPolicyStore(policyDb));
    Console.WriteLine("storage: PostgreSQL (policy_db)");
}

var app = builder.Build();

app.MapGet("/health", () => Results.Ok(new { status = "UP", service = "policy-service" }));

var policies = app.MapGroup("/api/policies");

policies.MapPost("/", (IssuePolicyRequest req, IPolicyStore repo) =>
{
    var errors = req.Validate();
    if (errors.Count > 0)
        return Results.BadRequest(new { error = "VALIDATION_FAILED", message = string.Join("; ", errors) });

    var policy = repo.Issue(req);
    return Results.Created($"/api/policies/{policy.Id}", policy);
});

policies.MapGet("/", (string? customerId, IPolicyStore repo) =>
    Results.Ok(repo.List(customerId)));

policies.MapGet("/{id}", (string id, IPolicyStore repo) =>
    repo.Find(id) is { } p
        ? Results.Ok(p)
        : Results.NotFound(new { error = "NOT_FOUND", message = $"Policy {id} not found" }));

// Lifecycle transitions: activate | lapse | reinstate | surrender | mature | cancel
policies.MapPost("/{id}/{action}", (string id, string action, IPolicyStore repo) =>
{
    if (repo.Find(id) is null)
        return Results.NotFound(new { error = "NOT_FOUND", message = $"Policy {id} not found" });
    try
    {
        return Results.Ok(repo.Transition(id, action));
    }
    catch (InvalidOperationException ex)
    {
        return Results.Conflict(new { error = "INVALID_TRANSITION", message = ex.Message });
    }
    catch (ArgumentException ex)
    {
        return Results.BadRequest(new { error = "BAD_REQUEST", message = ex.Message });
    }
});

app.Run();
