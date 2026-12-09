use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum Channel {
    Email,
    Sms,
    Whatsapp,
    Push,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum Template {
    PolicyIssued,
    PremiumDue,
    PaymentReceived,
    PaymentFailed,
    ClaimStatusChanged,
}

impl Template {
    /// Variables each template needs, in the order they appear.
    pub fn required_vars(self) -> &'static [&'static str] {
        match self {
            Template::PolicyIssued => &["name", "policyId", "sumAssured"],
            Template::PremiumDue => &["name", "policyId", "amount", "dueDate"],
            Template::PaymentReceived => &["name", "policyId", "amount", "paymentId"],
            Template::PaymentFailed => &["name", "policyId", "amount"],
            Template::ClaimStatusChanged => &["name", "claimId", "status"],
        }
    }

    fn text(self) -> &'static str {
        match self {
            Template::PolicyIssued => {
                "Dear {name}, your KSYS Life policy {policyId} with sum assured Rs {sumAssured} has been issued."
            }
            Template::PremiumDue => {
                "Dear {name}, premium of Rs {amount} for policy {policyId} is due on {dueDate}."
            }
            Template::PaymentReceived => {
                "Dear {name}, we received Rs {amount} for policy {policyId}. Ref: {paymentId}."
            }
            Template::PaymentFailed => {
                "Dear {name}, your payment of Rs {amount} for policy {policyId} failed. Please retry."
            }
            Template::ClaimStatusChanged => {
                "Dear {name}, your claim {claimId} is now {status}."
            }
        }
    }

    /// Fills the template. Returns the names of any missing variables as an error.
    pub fn render(self, vars: &HashMap<String, String>) -> Result<String, Vec<String>> {
        let missing: Vec<String> = self
            .required_vars()
            .iter()
            .filter(|v| !vars.contains_key(**v))
            .map(|v| v.to_string())
            .collect();
        if !missing.is_empty() {
            return Err(missing);
        }
        let mut out = self.text().to_string();
        for key in self.required_vars() {
            out = out.replace(&format!("{{{key}}}"), &vars[*key]);
        }
        Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn renders_all_variables() {
        let vars = HashMap::from([
            ("name".into(), "Asha".into()),
            ("claimId".into(), "CLM-1".into()),
            ("status".into(), "APPROVED".into()),
        ]);
        assert_eq!(
            Template::ClaimStatusChanged.render(&vars).unwrap(),
            "Dear Asha, your claim CLM-1 is now APPROVED."
        );
    }

    #[test]
    fn reports_missing_variables() {
        let vars = HashMap::from([("name".into(), "Asha".into())]);
        let err = Template::PremiumDue.render(&vars).unwrap_err();
        assert_eq!(err, vec!["policyId", "amount", "dueDate"]);
    }
}
