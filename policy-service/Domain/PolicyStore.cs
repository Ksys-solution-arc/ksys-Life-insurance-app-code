using System.Collections.Concurrent;

namespace Ksys.Policies.Domain;

/// <summary>Where policies are kept: PostgresPolicyStore (policy_db) or InMemoryPolicyStore.</summary>
public interface IPolicyStore
{
    Policy Issue(IssuePolicyRequest request);
    IEnumerable<Policy> List(string? customerId);
    Policy? Find(string id);
    /// <summary>Applies a lifecycle action atomically. Throws on an unknown or invalid action.</summary>
    Policy Transition(string id, string action);
}

/// <summary>The policy lifecycle, shared by every store.</summary>
public static class PolicyRules
{
    // action -> (allowed from-states, resulting state)
    private static readonly Dictionary<string, (PolicyStatus[] From, PolicyStatus To)> Transitions = new()
    {
        ["activate"]  = (new[] { PolicyStatus.Proposed }, PolicyStatus.Active),
        ["lapse"]     = (new[] { PolicyStatus.Active }, PolicyStatus.Lapsed),
        ["reinstate"] = (new[] { PolicyStatus.Lapsed }, PolicyStatus.Active),
        ["surrender"] = (new[] { PolicyStatus.Active, PolicyStatus.Lapsed }, PolicyStatus.Surrendered),
        ["mature"]    = (new[] { PolicyStatus.Active }, PolicyStatus.Matured),
        ["cancel"]    = (new[] { PolicyStatus.Proposed }, PolicyStatus.Cancelled),
    };

    public static Policy Apply(Policy current, string action)
    {
        if (!Transitions.TryGetValue(action.ToLowerInvariant(), out var rule))
            throw new ArgumentException($"Unknown action '{action}'. Use: {string.Join(", ", Transitions.Keys)}");
        if (!rule.From.Contains(current.Status))
            throw new InvalidOperationException($"Cannot {action} a policy in status {current.Status}");

        var updated = current with { Status = rule.To, UpdatedAt = DateTimeOffset.UtcNow };
        if (rule.To == PolicyStatus.Active && current.CommencementDate is null)
        {
            var start = DateOnly.FromDateTime(DateTime.UtcNow);
            updated = updated with { CommencementDate = start, MaturityDate = start.AddYears(current.TermYears) };
        }
        return updated;
    }

    public static Policy NewPolicy(string id, IssuePolicyRequest r)
    {
        var now = DateTimeOffset.UtcNow;
        return new Policy(id, r.CustomerId, r.ProductType, r.SumAssured, r.TermYears, r.PremiumAmount,
            r.PremiumFrequency, r.Nominees ?? new List<Nominee>(), PolicyStatus.Proposed, null, null, now, now);
    }
}

public class InMemoryPolicyStore : IPolicyStore
{
    private readonly ConcurrentDictionary<string, Policy> _policies = new();
    private long _sequence = 500000;

    public Policy Issue(IssuePolicyRequest r)
    {
        var policy = PolicyRules.NewPolicy($"POL-{Interlocked.Increment(ref _sequence)}", r);
        _policies[policy.Id] = policy;
        return policy;
    }

    public IEnumerable<Policy> List(string? customerId) =>
        customerId is null ? _policies.Values : _policies.Values.Where(p => p.CustomerId == customerId);

    public Policy? Find(string id) => _policies.GetValueOrDefault(id);

    public Policy Transition(string id, string action)
    {
        lock (_policies)
        {
            var updated = PolicyRules.Apply(_policies[id], action);
            _policies[id] = updated;
            return updated;
        }
    }
}
