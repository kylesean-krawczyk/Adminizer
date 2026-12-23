# Adminizer admin guide

Short instructions for administrators. "Admin" here means the Admin or Master Admin role. The admin pages (Users, Tool Registry, Audit Log) are in the left-hand menu and only admins see them.

## Who can see what
- **Admins** see every department.
- **Users** see only the departments they've been given.
- An item marked **Admin only** is hidden from everyone except admins, even its owner.

## Invite someone with department access
1. Open **Users** and click the invite button at the top right.
2. Enter their email address, their name (optional) and a role.
3. For the **User** role, tick at least one department. Admins don't need any.
4. Send it. They get an email with a link. If the email doesn't arrive, copy the link from the confirmation screen and send it yourself.

To change departments later: **Users**, find the person, click **Edit** in the Departments column. If you take away a department, check whether they own anything there (see "Assign owners").

## Add a tool
1. Open the department's page and click **Add Tool** in the Department Tools section, or use **Tool Registry** in the menu.
2. Fill in the name, home department and purpose. A tool shows only on its home department's page.
3. Choose the type:
   - **Launch link:** opens the vendor's website.
   - **Status card:** shows the most urgent status of the compliance items linked to it.
   - **API:** only for a real connection that has been built. Choosing it doesn't create one.
4. **Credential Location** is where the login is kept, for example "Bitwarden > Finance folder". Never type a password or key anywhere in Adminizer.
5. Save. Add how-to PDFs or links on the tool's card.

If you rename the Arizona Corporation Commission tool, its "Standing" box disappears, because the box is found by the tool's name.

## Add a compliance item
1. On the department's page, click **Add Item** in the Compliance Items section.
2. Enter a title, a type, and an expiration date or next due date. If both are set, the earlier one counts. Tick **Does not expire** if there's no expiration date.
3. Choose an owner and a backup owner.
4. Optional: link it to a tool so the tool's status card shows it.
5. Save, then open the item to upload its document. Uploading again adds a new version; old versions stay.

**Repeats** is a label only. After each cycle, someone must change the next due date by hand, or the item becomes overdue.

Statuses: **Overdue** (date has passed), **Due soon** (within 90 days), **Current**, **No expiration**.

## Assign owners
- Only admins can choose or change owners. Open the item and click **Edit**.
- The list shows only people who can see that department. If someone is missing, give them the department first.
- Owners can edit the item's dates and upload new versions. They can't delete it.
- The **Needs date or owner** filter shows items nobody will be reminded about.

## When reminders go out
A job runs every day at 7:00 AM Arizona time.

| When | Who hears about it |
|---|---|
| 90, 60, 30, 14 and 7 days before, and on the due date | The owner, by email and in the bell |
| The day after the due date, then every 7 days until fixed | The owner and backup owner, by email and in the bell. Other admins get one summary email |

- Each reminder is sent once per person per due date. Changing the due date starts a new set.
- An item added late gets the step it has already reached. For example, one added 45 days out gets the 60-day reminder.
- No owner, no reminders until it's overdue. No date, or "Does not expire", means none at all.
- **Run reminders now** on the Compliance Items section does the same job immediately. In practice mode it shows what would be sent without sending it.
- **Send test notification** on an item sends a real email, even in practice mode.

## Document Center
- Files can be up to 25 MB: PDF, Word, Excel, CSV, plain text, PNG, JPEG or GIF.
- Everyone in the organization can see these documents. Sensitive files belong on an **Admin only** compliance item.
- Only the person who uploaded a document, or an admin, can delete it. Documents added before December 2026 have no recorded uploader, so only admins can delete those.
- Always delete documents in Adminizer, never in Supabase.

## Audit log
**Audit Log** in the menu shows who changed documents, item owners and dates, tools, roles and department access, and when. Filter it by type, person or date.
- It starts on the day it was installed; earlier actions aren't in it.
- Lines can't be edited or deleted in Adminizer.
- "System" means the change was made outside a signed-in session, for example in Supabase.
