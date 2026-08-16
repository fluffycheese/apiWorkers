# KnowBe4 Workers

Integration with the [KnowBe4 Reporting API](https://developer.knowbe4.com/rest/reporting) to surface security awareness training data on your Homepage dashboard.

## Prerequisites

### Generate a Reporting API Key

1. Log in to your [KnowBe4 console](https://training.knowbe4.com)
2. Navigate to **Account Settings** → **Account Integrations** → **API**
3. Under the **Reporting** tab, click **Generate new API token**
4. Make a note of the generated token — you'll need it in the next step

> [!NOTE]
> Reporting API access requires a **Platinum**, **Diamond**, **SAT Foundation**, or **SAT Advanced** subscription.

## Overdue Training Worker

This worker queries all **active** training campaigns and their **overdue** enrollments, calculates how many days each user is overdue (based on the campaign's end date), and returns a flat list sorted by worst offenders first.

### Output

```json
{
  "totalOverdueUsers": 7,
  "overdueList": [
    { "name": "Jane Smith",   "campaign": "Phishing Basics Q3", "daysOverdue": 21 },
    { "name": "John Doe",     "campaign": "Phishing Basics Q3", "daysOverdue": 14 },
    { "name": "Alice Jones",  "campaign": "Password Security",  "daysOverdue": 3  }
  ]
}
```

### Deployment

1. Create the Cloudflare worker
2. Create and bind the Secrets Store value — **Secret name:** `KNOWBE4_API_KEY`, **Value:** your Reporting API token
3. Set a cron schedule (every 1–4 hours is reasonable)

> [!NOTE]
> See `README.md` at the root of this repo for instructions on worker creation, Secrets Store setup, and cron scheduling.

4. Copy `overdueTraining.js` into your Cloudflare worker and deploy

> [!TIP]
> The `BASE_URL` in the worker is set to the EU region (`https://eu.api.knowbe4.com/v1`). If your account is on a different region, change the prefix to `us`, `uk`, `ca`, or `de`.

### Homepage Integration

1. Open `homepage/config/services.yaml` and paste in the contents of [`dashboards/homepage.yaml`](dashboards/homepage.yaml), replacing any `<variables>`
2. Optionally place a KnowBe4 icon at `homepage/config/icons/knowbe4.png`

The dynamic-list widget will display up to 10 users (configurable via `limit:`), showing each user's full name on the left and days overdue on the right, sorted worst-first.
