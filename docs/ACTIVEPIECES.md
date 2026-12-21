# Activepieces: crew notification (optional)

When you **Approve** an action that needs field work (for example "move 4 chargers to other phases"), the backend creates a work order and
POSTs it as JSON to an Activepieces webhook. Activepieces then sends the crew an email, chat message or whatever you build.

**Activepieces is optional.** If it is not running, the same message appears in the **Crew mailbox** panel on the page
(badge "on-screen only"), so the demo works fully offline. With Activepieces up, the badge reads "via Activepieces" and the header pill turns green.

## 1. Start it (needs Docker Desktop)

```powershell
cd docker/activepieces
docker compose up -d
```

Open http://localhost:8080 and create the local admin account (first start takes a minute or two).

## 2. Build the flow

1. New flow, trigger **Webhook** (Catch Webhook). Copy its **live** URL (looks like `http://localhost:8080/api/v1/webhooks/XXXXXXXX`).
2. Add an action such as **Send Email** (or Slack/Teams). Map fields from the trigger body:
   `to_crew`, `subject`, `body`, `work_order_id`, `dt_id`.
3. Publish the flow.

## 3. Tell the backend where it is

Put the URL in the `.env` file at the repo root (this file is git-ignored):

```
ACTIVEPIECES_WEBHOOK_URL=http://localhost:8080/api/v1/webhooks/XXXXXXXX
```

Restart the backend. Approve a field-work action: the audit log shows `activepieces notification sent`.

## Payload sent

```json
{"work_order_id": "WO-001-2", "dt_id": "DT-08", "to_crew": "Field crew, Pune distribution",
 "subject": "WO-001-2: Work order: move 4 chargers ...", "body": "Work order WO-001-2\nLocation: ..."}
```

All text is built from the stored action (no AI wording), and everything is synthetic demo data.
