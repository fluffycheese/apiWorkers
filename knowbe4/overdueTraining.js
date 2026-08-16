export default {
  async fetch(request, env) {

    // --- Load secrets via Secrets Store ---
    const API_KEY = await env.KNOWBE4_API_KEY.get();

    // --- User-provided constants ---
    const BASE_URL = "https://eu.api.knowbe4.com/v1"; // change region prefix if needed: us, eu, uk, ca, de

    // --- Validate secrets ---
    if (!API_KEY) {
      return new Response(JSON.stringify({
        error: "Missing KNOWBE4_API_KEY"
      }), { status: 500, headers: { "Content-Type": "application/json" } });
    }

    const authHeaders = {
      Authorization: `Bearer ${API_KEY}`,
      Accept: "application/json"
    };

    // --- Parse KnowBe4 relative_duration strings into milliseconds ---
    // Handles values like "1 week", "2 weeks", "3 months", "1 year", "30 days" etc.
    function parseDurationMs(durationStr) {
      if (!durationStr) return null;
      const match = durationStr.toLowerCase().match(/^(\d+)\s*(day|week|month|year)s?$/);
      if (!match) return null;
      const n = parseInt(match[1], 10);
      const daysMap = { day: 1, week: 7, month: 30, year: 365 };
      return n * (daysMap[match[2]] || 0) * 24 * 60 * 60 * 1000;
    }

    // --- 1. Fetch all active campaigns (paginated), return a lookup map by campaign_id ---
    //     NOTE: exclude_percentages=true is required, otherwise the API caps results at 10 per page
    async function getActiveCampaigns() {
      const campaigns = {};
      let page = 1;
      const perPage = 500;

      while (true) {
        const resp = await fetch(
          `${BASE_URL}/training/campaigns?exclude_percentages=true&page=${page}&per_page=${perPage}`,
          { headers: authHeaders }
        );

        if (!resp.ok) {
          throw new Error(`Campaigns fetch failed: ${resp.status}`);
        }

        const data = await resp.json();
        if (!Array.isArray(data) || data.length === 0) break;

        for (const c of data) {
          if (c.status === "In Progress") {
            campaigns[c.campaign_id] = {
              name: c.name,
              durationType: c.duration_type,
              endDate: c.end_date ? new Date(c.end_date) : null,
              relativeDurationMs: parseDurationMs(c.relative_duration)
            };
          }
        }

        if (data.length < perPage) break;
        page++;
      }

      return campaigns;
    }

    // --- 2. Fetch all enrollments (paginated), excluding archived users ---
    //     NOTE: the enrollments endpoint does not support a status query filter — we filter client-side
    //     NOTE: include_campaign_id=true is required so we can join against the campaigns map
    //     NOTE: exclude_archived_users=true filters out archived users
    async function getPastDueEnrollments() {
      const enrollments = [];
      let page = 1;
      const perPage = 500;

      while (true) {
        const resp = await fetch(
          `${BASE_URL}/training/enrollments?include_campaign_id=true&exclude_archived_users=true&page=${page}&per_page=${perPage}`,
          { headers: authHeaders }
        );

        if (!resp.ok) {
          throw new Error(`Enrollments fetch failed: ${resp.status}`);
        }

        const data = await resp.json();
        if (!Array.isArray(data) || data.length === 0) break;

        // Filter client-side: only keep Past Due enrollments
        enrollments.push(...data.filter(e => e.status === "Past Due"));

        if (data.length < perPage) break;
        page++;
      }

      return enrollments;
    }

    // --- 3. Calculate days overdue, handling both fixed and relative campaign end dates ---
    // - "Specific End Date": overdue from campaign end_date
    // - "Relative End Date": overdue from enrollment_date + relative_duration (per user)
    // - "No End Date":       cannot calculate — returns null (excluded from output)
    function calcDaysOverdue(campaign, enrollment) {
      const now = new Date();

      if (campaign.durationType === "Specific End Date" && campaign.endDate) {
        return Math.max(0, Math.floor((now - campaign.endDate) / (1000 * 60 * 60 * 24)));
      }

      if (campaign.durationType === "Relative End Date" && campaign.relativeDurationMs) {
        const enrolledAt = new Date(enrollment.enrollment_date);
        const dueAt = new Date(enrolledAt.getTime() + campaign.relativeDurationMs);
        return Math.max(0, Math.floor((now - dueAt) / (1000 * 60 * 60 * 24)));
      }

      return null; // "No End Date" — cannot determine overdue duration
    }

    // --- Put it all together ---
    try {
      const activeCampaigns = await getActiveCampaigns();
      const allPastDue = await getPastDueEnrollments();

      // Deduplicate by user+campaign: the API returns one record per module, not per campaign.
      // A user with 3 overdue modules in one campaign would otherwise appear 3 times.
      // We keep the entry with the highest daysOverdue for each unique user+campaign pair.
      const seen = new Map();

      for (const e of allPastDue) {
        const campaign = activeCampaigns[e.campaign_id];
        if (!campaign) continue;

        const days = calcDaysOverdue(campaign, e);
        if (days === null) continue; // skip "No End Date" campaigns — no due date to calculate from

        const key = `${e.user.id}__${e.campaign_id}`;
        const existing = seen.get(key);
        if (!existing || days > existing.daysOverdue) {
          seen.set(key, {
            name: `${e.user.first_name} ${e.user.last_name}`.trim(),
            campaign: campaign.name,
            daysOverdue: days
          });
        }
      }

      const overdueList = Array.from(seen.values())
        .sort((a, b) => b.daysOverdue - a.daysOverdue);

      return new Response(JSON.stringify({
        totalOverdueUsers: overdueList.length,
        overdueList
      }, null, 2), {
        headers: { "Content-Type": "application/json" }
      });

    } catch (e) {
      return new Response(JSON.stringify({ error: e.message }), {
        status: 500,
        headers: { "Content-Type": "application/json" }
      });
    }
  }
};
