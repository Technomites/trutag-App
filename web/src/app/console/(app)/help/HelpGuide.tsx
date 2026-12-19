'use client';
import Link from 'next/link';
import { Banner, StatusPill } from '@/ui';
import { HelpCode as C, HelpPage, HelpTerms, type HelpSectionData } from '@/app/_help/HelpLayout';

/* ------------------------------------------------------------------ content */

const SECTIONS: HelpSectionData[] = [
  {
    id: 'quick-start',
    title: 'Quick start: your first client',
    icon: 'check-circle',
    lead: 'Follow these steps in order to take a new brand from nothing to its first verified tap.',
    links: [{ href: '/console/clients/new', label: 'Open New client' }],
    body: (
      <>
        <Banner tone="info" title="Before you start.">
          Check that email works. It sends password reset links, alerts and daily summaries. Go to Email settings and use Send test.
          Client admins don’t need email to get started: you set their password yourself.
        </Banner>
        <ol>
          <li>
            <strong>Add the industry.</strong> Go to <Link href="/console/industries">Industries</Link> and choose <strong>Add industry</strong>.
            Enter the <strong>Industry name</strong> and press <strong>Add industry</strong>. Skip this if the industry is already listed.
          </li>
          <li>
            <strong>Add the client.</strong> Go to <Link href="/console/clients">Clients</Link> and choose <strong>New client</strong>.
            The form has four steps:
            <ul>
              <li><strong>Brand:</strong> the <strong>Brand name</strong>, a <strong>Client code</strong> of 2–4 letters (it starts every serial, like <C>IIN-000001</C>), the website and the <strong>Industry</strong>.</li>
              <li><strong>Theme:</strong> upload the logo and pick the <strong>Brand colour</strong>, or choose <strong>Skip, use iinovon theme</strong>.</li>
              <li><strong>Client admin:</strong> the <strong>Full name</strong> and <strong>Email</strong> of the person at the brand who will run their dashboard, and a <strong>Password</strong> typed twice (<strong>Confirm password</strong>).</li>
              <li><strong>Review:</strong> check everything and press <strong>Create client</strong>. The client admin can sign in straight away. No email is sent: share the email and password with them yourself, in a safe way.</li>
            </ul>
          </li>
          <li>
            <strong>Create a station.</strong> Go to <Link href="/console/stations">Stations</Link>, choose <strong>Add station</strong>, enter
            the <strong>Station name</strong> and <strong>Where it is</strong>, then press <strong>Add station</strong>. Press <strong>Copy token</strong>.
            The token starts with <C>stn_</C> and is shown only once.
          </li>
          <li>
            <strong>Connect the Encoding Station PC.</strong> Start the station app on the PC, paste the token into <strong>New station token</strong>{' '}
            and press <strong>Connect station</strong>. See <a href="#stations">Stations and the Encoding Station app</a> for the details.
          </li>
          <li>
            <strong>The client sets up its dashboard.</strong> The client admin signs in with the email and password you gave them (email and password only, no 6-digit code). They can change the password from My profile. Then they create,
            in this order: a key batch (<strong>Key batches</strong> → <strong>New key batch</strong>), products (<strong>Products</strong> → <strong>New product</strong>)
            and a batch of tags for a product (<strong>Batches</strong>). You can help them with <strong>Open dashboard</strong> on the client’s page.
          </li>
          <li>
            <strong>Encode the tags at the station.</strong> Sign in on the station, choose the <strong>Batch</strong>, press <strong>Load batch</strong>,
            then <strong>Start</strong>. Put one tag flat on the reader at a time and write the serial it shows on the tag’s backing paper.
            Press <strong>Finish batch</strong> when you’re done.
          </li>
          <li>
            <strong>Tap to verify.</strong> Tap one finished tag with a phone. You should see <strong>Genuine</strong> in the client’s colours.
          </li>
          <li>
            <strong>Watch alerts.</strong> <strong>Open alerts</strong> on the <Link href="/console/overview">Overview</Link> counts Not genuine and reused-link taps
            across all clients. Each client checks its own on its <strong>Alerts</strong> page.
          </li>
        </ol>
      </>
    ),
  },
  {
    id: 'signing-in',
    title: 'Signing in and your profile',
    icon: 'profile',
    lead: 'Super Admins sign in to the console with email and password only. There is no 6-digit code for you.',
    links: [{ href: '/console/profile', label: 'Open My profile' }],
    body: (
      <>
        <h3>Sign in</h3>
        <ol>
          <li>Go to the console sign-in page (<C>/super-admin</C>).</li>
          <li>Enter your <strong>Email</strong> and <strong>Password</strong> and press <strong>Sign in</strong>.</li>
          <li>After 5 wrong passwords in a row, sign-in pauses for 15 minutes for that email. Wait, then try again.</li>
        </ol>
        <h3>Forgot your password?</h3>
        <ol>
          <li>Ask another Super Admin to open <Link href="/console/team">iinovon team</Link>.</li>
          <li>They press the <strong>Send password reset</strong> button on your row, then <strong>Send reset link</strong>.</li>
          <li>Open the link in the email and choose a new password. You can’t reuse a recent one.</li>
        </ol>
        <p className="muted">Tip: keep at least two Super Admins, so someone can always send you a reset link.</p>
        <h3>My profile</h3>
        <ul>
          <li>Change your <strong>Full name</strong> and press <strong>Save changes</strong>. Your email can only be changed by another Super Admin, from iinovon team.</li>
          <li><strong>Change password:</strong> enter the <strong>Current password</strong>, the <strong>New password</strong> and <strong>Confirm new password</strong>. You’re signed out on your other devices and we email you to confirm.</li>
          <li>If you’re still signed in on another device, a <strong>Sign out other devices</strong> button shows the count. Use it if you left the console open somewhere else.</li>
          <li><strong>Password history</strong> shows when your password last changed and every change or reset link, with who did it, the device and IP address.</li>
          <li><strong>Recent sign-ins</strong> lists each sign-in with its result, device and IP address. If you see one that wasn’t you, change your password now.</li>
        </ul>
      </>
    ),
  },
  {
    id: 'clients',
    title: 'Clients',
    icon: 'clients',
    lead: 'A client is a brand that uses TRUTAG. Each client sees only its own products, tags and taps.',
    links: [{ href: '/console/clients', label: 'Open Clients' }],
    body: (
      <>
        <h3>Add a client</h3>
        <p>Choose <strong>New client</strong> and follow the four steps (Brand, Theme, Client admin, Review). Nothing is created until you press <strong>Create client</strong> on the last step. On the Client admin step you set their <strong>Password</strong>. They can sign in at once. No email is sent, so share the password with them yourself.</p>
        <h3>Edit a client</h3>
        <ol>
          <li>Open the client and press <strong>Edit details</strong> at the top of its page (or press the <strong>Edit details</strong> button on its row in the Clients list).</li>
          <li>Change the <strong>Brand name</strong>, <strong>Website</strong>, <strong>Industry</strong> or <strong>Status</strong>.</li>
          <li>The <strong>Client code</strong> can only change while the client has no tags. Once tags carry the code, it’s locked.</li>
          <li>Press <strong>Save client</strong>.</li>
        </ol>
        <h3>Theme and client admins</h3>
        <ul>
          <li>On the client’s page, <strong>Theme and branding</strong> sets the logo and <strong>Brand colour</strong> customers see after a tap. Press <strong>Save theme</strong>, or <strong>Use iinovon theme</strong> to go back to the default. Only iinovon can change the theme.</li>
          <li><strong>Add client admin</strong> adds another admin. Enter their <strong>Full name</strong>, <strong>Email</strong> and <strong>Password</strong>, then press <strong>Add client admin</strong>. They can sign in at once. Share the password with them.</li>
          <li>The status <strong>Invited</strong> only shows on old accounts that never set a password. Use <strong>Edit login</strong> to set one. That makes the account Active.</li>
        </ul>
        <h3>Change a client admin’s email or password</h3>
        <ol>
          <li>Open the client. In <strong>Client admins</strong>, press <strong>Edit login</strong> on their row.</li>
          <li>Change the <strong>Full name</strong> or the <strong>Email</strong> they sign in with.</li>
          <li>To set a new password, fill in <strong>New password</strong> and <strong>Confirm password</strong>. Leave it empty to keep their current one.</li>
          <li>Press <strong>Save</strong>. A new email or password signs them out everywhere.</li>
          <li>No email is sent. Tell them their new sign-in details yourself.</li>
        </ol>
        <h3>Pause and resume</h3>
        <p>To pause, open <strong>Edit details</strong>, set <strong>Status</strong> to <strong>Paused</strong> and save. While a client is paused:</p>
        <ul>
          <li>All its data is kept.</li>
          <li>Its users can’t sign in, and its password reset links don’t work.</li>
          <li>Stations can’t see or encode its batches.</li>
          <li>Tags already on products still verify for customers.</li>
        </ul>
        <p>To resume, set <strong>Status</strong> back to <strong>Active</strong>.</p>
        <h3>View as the client</h3>
        <ol>
          <li>Open the client and press <strong>Open dashboard</strong> at the top of its page, or press the <strong>Open dashboard</strong> button on its row in the Clients list.</li>
          <li>You see their dashboard with full Client admin access. An <strong>iinovon staff view</strong> banner stays on screen the whole time.</li>
          <li>Everything you do is logged in both the client’s audit trail and the console audit trail. The session ends after 1 hour.</li>
        </ol>
        <h3>Allow data backup</h3>
        <p>On the client’s page, the <strong>Data backup</strong> card has the switch <strong>Allow this client to download a backup of its data</strong>. When it’s on, their Client admin gets a <strong>Data backup</strong> section in Settings. It downloads a ZIP of CSV files with only that client’s data. Passwords, sign-in secrets and tag keys are never included. Recent downloads show under the switch.</p>
        <h3>Delete a client</h3>
        <p>Press <strong>Delete</strong> at the top of the client’s page (or the <strong>Delete client</strong> button on its row) and type the brand name to confirm. A client with tags can’t be deleted, because customers who tap them would see an error. Pause it instead.</p>
      </>
    ),
  },
  {
    id: 'industries',
    title: 'Industries',
    icon: 'industries',
    lead: 'The list of industries you pick from when you add or edit a client.',
    links: [{ href: '/console/industries', label: 'Open Industries' }],
    body: (
      <>
        <ol>
          <li><strong>Add:</strong> choose <strong>Add industry</strong>, enter the <strong>Industry name</strong> and an optional <strong>Description</strong>, then press <strong>Add industry</strong>.</li>
          <li><strong>Edit:</strong> press the <strong>Edit industry</strong> button on its row, change it and press <strong>Save industry</strong>. Clients that use it show the new name too.</li>
          <li><strong>Delete:</strong> press the <strong>Delete industry</strong> button on its row and confirm.</li>
        </ol>
        <p>You can’t delete an industry that clients use. Select the number in the <strong>Clients</strong> column to see them, move them to another industry, then delete it.</p>
      </>
    ),
  },
  {
    id: 'stations',
    title: 'Stations and the Encoding Station app',
    icon: 'stations',
    lead: 'A station is a PC with an NFC reader that writes the tags. It holds no keys. It asks the server for one tag’s keys at a time.',
    links: [{ href: '/console/stations', label: 'Open Stations' }, { href: '/console/stations/new', label: 'Open Add station' }],
    body: (
      <>
        <h3>Add a station</h3>
        <ol>
          <li>Go to <strong>Stations</strong> and choose <strong>Add station</strong>.</li>
          <li>Enter the <strong>Station name</strong> (like Packing line 2) and <strong>Where it is</strong> (like Factory, Lahore). Press <strong>Add station</strong>.</li>
          <li>Press <strong>Copy token</strong>. The token looks like <C>stn_…</C>. It’s shown once only; iinovon keeps just a fingerprint of it.</li>
          <li>Press <strong>Done</strong>. The station shows as Waiting until it first signs in.</li>
        </ol>
        <h3>Connect the PC</h3>
        <ol>
          <li>Make sure the TRUTAG server is running.</li>
          <li>On the PC, open a terminal in the project folder and run <C>npm run station</C>. (Or start the installed TRUTAG Encoding Station app.)</li>
          <li>If the server isn’t on this PC, set the <strong>Server address</strong> under Station settings. Anything other than localhost must start with <C>https://</C>.</li>
          <li>Paste the token into <strong>New station token</strong> and press <strong>Connect station</strong>.</li>
          <li>
            Sign in with your <strong>Email</strong> and <strong>Password</strong>.
            <ul>
              <li>Super Admins: leave the <strong>6-digit code</strong> empty.</li>
              <li>Operators: enter the code from their authenticator app.</li>
            </ul>
          </li>
          <li>Choose the <strong>Batch</strong>, and optionally <strong>How many</strong> tags to encode now. Pick the <strong>Reader</strong> and press <strong>Load batch</strong>.</li>
          <li>Press <strong>Start</strong> and put one tag flat on the reader. Keep other tags at least an arm’s length away.</li>
          <li>Write each serial on its backing paper. Use <strong>Pause after this tag</strong> for a break and <strong>Finish batch</strong> at the end. Tags not encoded stay in the batch for later.</li>
        </ol>
        <h3>Key requests</h3>
        <p>The <strong>Key requests</strong> tab on the Stations page lists every time a station asked for a tag’s keys: the station, operator, client, serial, UID and whether the keys were issued or refused. Use <strong>Export CSV</strong> to save it.</p>
        <h3>Revoke a station</h3>
        <ol>
          <li>On <strong>Stations</strong>, press the <strong>Revoke station</strong> button on its row, then <strong>Revoke station</strong> again to confirm.</li>
          <li>The station can’t get keys any more and anyone signed in on it is signed out at once. The app shows <strong>This station is turned off</strong>.</li>
          <li>To use that PC again, add it as a new station and paste the new token.</li>
        </ol>
      </>
    ),
  },
  {
    id: 'team',
    title: 'iinovon team',
    icon: 'team',
    lead: 'The iinovon staff who can use this console or encode tags.',
    links: [{ href: '/console/team', label: 'Open iinovon team' }],
    body: (
      <>
        <h3>Roles</h3>
        <ul>
          <li><strong>Super Admin:</strong> onboards clients, sets themes, opens any client dashboard and manages this team. Signs in with email and password.</li>
          <li><strong>Operator:</strong> signs in at encoding stations only. Operators must use two-factor sign-in: a 6-digit code from an authenticator app.</li>
        </ul>
        <h3>Add a teammate</h3>
        <ol>
          <li>Choose <strong>Add teammate</strong>. Enter the <strong>Full name</strong> and <strong>Email</strong> and choose the <strong>Role</strong>.</li>
          <li>A <strong>Temporary password</strong> is made for you. Press <strong>Copy</strong> and give it to them in person.</li>
          <li>Press <strong>Add teammate</strong>.</li>
          <li>They sign in at the console with it and choose their own password. Operators then set up two-factor and save their recovery codes. After that, operators sign in at the station.</li>
        </ol>
        <h3>Manage a teammate</h3>
        <p>Use the buttons on their row (point at one to see what it does):</p>
        <ul>
          <li><strong>Edit member:</strong> change name, email or role. A role change signs them out everywhere. You can’t change your own role.</li>
          <li><strong>Send password reset:</strong> emails them a reset link.</li>
          <li><strong>Set password:</strong> type or generate a new password for them, no email needed. They’re signed out everywhere and use it next time. Tick <strong>Ask them to change it at next sign-in</strong> if they should pick their own.</li>
          <li><strong>Reset two-factor</strong> (operators): use it when they lose their phone. They set it up again at their next sign-in.</li>
          <li><strong>Deactivate</strong> / <strong>Activate:</strong> stops or restores all access, console and stations.</li>
          <li><strong>Delete member:</strong> removes the account for good. What they did stays in the audit trail.</li>
        </ul>
      </>
    ),
  },
  {
    id: 'email',
    title: 'Email settings',
    icon: 'mail',
    lead: 'The mail server TRUTAG Signal uses for password reset links, alerts and daily summaries.',
    links: [{ href: '/console/email-settings', label: 'Open Email settings' }],
    body: (
      <>
        <ol>
          <li>Turn on <strong>Send emails</strong>. When it’s off, emails stay in the outbox and nobody receives them.</li>
          <li>Enter the <strong>SMTP server</strong> (like smtp.gmail.com), the <strong>Security</strong> (STARTTLS on port 587, or SSL/TLS on port 465) and the <strong>Port</strong>.</li>
          <li>Enter the <strong>Username</strong> and <strong>Password</strong> if your server needs them. For Gmail, use an app password, not your normal one. Leave the password empty to keep the saved one.</li>
          <li>Under <strong>Sender</strong>, enter the <strong>From name</strong>, <strong>From email</strong> and an optional <strong>Support email</strong> (shown at the bottom of every email).</li>
          <li>Under <strong>Send a test email</strong>, enter an address and press <strong>Send test</strong>. The test uses the values in the form, even before you save.</li>
          <li>Press <strong>Save email settings</strong>. New emails use them straight away.</li>
        </ol>
        <p>Until you save this page once, the server uses the mail settings from its <C>.env</C> file. The page then shows <strong>Using the server’s .env file</strong>.</p>
      </>
    ),
  },
  {
    id: 'backups',
    title: 'Backups',
    icon: 'download',
    lead: 'Copies of the whole database. Take one now, download it, restore it, or let the schedule take them for you.',
    links: [{ href: '/console/backups', label: 'Open Backups' }],
    body: (
      <>
        <Banner tone="warning" title="Keep backup files safe.">
          A full backup holds every client’s data. Restoring one only works with the same KMS_MASTER_KEY and SECRETS_KEY in the server’s .env file.
        </Banner>
        <h3>Back up, download and import</h3>
        <ul>
          <li><strong>Back up now</strong> first asks where to save the file on your computer. Pick a folder, then the backup is taken and saved there. Press Cancel to stop without a backup.</li>
          <li>Chrome and Edge show this Save dialog. Firefox and Safari can’t, so the file goes to the browser’s downloads folder.</li>
          <li>The server always keeps its own copy too, so the backup shows in the history and can be restored.</li>
          <li>To save an older backup, press the <strong>Download</strong> button on its row. It asks where to save in the same way.</li>
          <li><strong>Import backup</strong> uploads a <C>.gz</C> backup file from your computer. It then offers to restore it.</li>
          <li>The <strong>Delete backup</strong> button on a row removes that backup file from the server for good.</li>
        </ul>
        <h3>Restore a backup</h3>
        <ol>
          <li>Press the <strong>Restore this backup</strong> button on the backup’s row.</li>
          <li>Type <C>RESTORE</C> and press <strong>Restore database</strong>.</li>
          <li>A safety copy of today’s data is taken first, so you can undo the restore by restoring that copy.</li>
          <li>All clients, products, tags, users and settings go back to how they were at the backup. The audit trails are never overwritten; they keep their full history.</li>
          <li>Everyone, you included, is signed out. Sign in again.</li>
        </ol>
        <h3>Automatic backups</h3>
        <ol>
          <li>Turn on <strong>Take backups on a schedule</strong>.</li>
          <li>Choose <strong>How often</strong>: <strong>Every day</strong> or <strong>Every week</strong> (then pick the <strong>Day</strong>).</li>
          <li>Set the <strong>Time (Pakistan)</strong>.</li>
          <li>Set <strong>Keep the last</strong>: how many scheduled backups to keep. Older ones are deleted.</li>
          <li>Press <strong>Save schedule</strong>. The next run time shows at the top of the card. The server has to be running at that time.</li>
        </ol>
        <h3>Also save a copy to a folder</h3>
        <p>
          In <strong>Automatic backups</strong>, fill in <strong>Also save a copy to this folder</strong>, like <C>D:\Backups\TRUTAG</C>, and press <strong>Save schedule</strong>.
          From then on, every new backup, manual or scheduled, is also copied there. This is a folder on the computer that runs the TRUTAG server, not on yours.
          The server checks it can write there when you save. TRUTAG never deletes files in that folder. Leave the box empty to turn it off.
        </p>
        <p>If a copy fails, for example because the drive is unplugged, the backup still finishes on the server. Its row shows the reason under <strong>Done</strong>.</p>
        <h3>Client data exports</h3>
        <p>When a client may download its own data (see <a href="#clients">Allow data backup</a>), each download is listed here as <strong>Client download</strong> with the client’s name. Use the <strong>Type</strong> filter to see only these. They’re only CSV exports for the client, so they can’t be restored.</p>
      </>
    ),
  },
  {
    id: 'audit',
    title: 'Audit trail',
    icon: 'audit',
    lead: 'Everything iinovon staff did in this console. Entries can’t be edited or deleted, by anyone.',
    links: [{ href: '/console/audit', label: 'Open Audit trail' }],
    body: (
      <>
        <h3>What’s logged</h3>
        <ul>
          <li>Sign-ins, failed sign-ins and paused sign-ins, in the console and at stations.</li>
          <li>Changes to clients, themes, industries, the team, stations, email settings and backups.</li>
          <li>Every time someone opens a client’s dashboard, and what they did there.</li>
          <li>Exports. Exporting the audit trail is itself logged.</li>
        </ul>
        <p>Each entry shows <strong>When</strong>, <strong>Who</strong>, <strong>Action</strong>, <strong>Area</strong>, <strong>Detail</strong> and the <strong>IP address</strong>.</p>
        <h3>Find an entry</h3>
        <ol>
          <li>Search by person, action or detail.</li>
          <li>Open the filters to narrow by <strong>Person</strong>, <strong>Action</strong>, <strong>Area</strong> and <strong>Date, from</strong> / <strong>Date, to</strong>.</li>
          <li>Press <strong>Export CSV</strong> to save what you see.</li>
        </ol>
        <h3>Tamper-evident</h3>
        <p>Each entry stores a fingerprint (hash) of the entry before it, so the entries form a chain. If anyone changed or removed an entry directly in the database, the chain would break and show it.</p>
      </>
    ),
  },
  {
    id: 'tap-results',
    title: 'Tap results explained',
    icon: 'tags',
    lead: 'What a customer sees after tapping a tag with their phone.',
    body: (
      <>
        <HelpTerms items={[
          [<StatusPill status="genuine" tip="">Genuine</StatusPill>, 'The tag passed the check. The customer sees the client’s logo and colour, the product, and buttons to register a warranty or report a problem.'],
          [<StatusPill status="not_genuine" tip="">Not genuine</StatusPill>, 'The tag failed the check: unknown tag, wrong signature, a damaged link or a voided tag. The customer is told not to trust the product and is asked to report it. An alert opens for the client.'],
          [<StatusPill status="link_used" tip="">Link already used</StatusPill>, 'Each tap makes a new one-time link. This link was opened before, so it may have been copied from a real tag. The customer is asked to tap the tag itself. An alert opens for the client.'],
        ]} />
        <p>Not genuine and Link already used taps show in the client’s <strong>Alerts</strong> and in <strong>Open alerts</strong> on your Overview.</p>
      </>
    ),
  },
  {
    id: 'faq',
    title: 'FAQ and troubleshooting',
    icon: 'help',
    lead: 'Quick answers to common problems.',
    faqs: [
      {
        id: 'client-cant-sign-in',
        q: 'A client can’t sign in.',
        a: (
          <ul>
            <li>Is the client paused? Paused clients’ users can’t sign in. Set <strong>Status</strong> back to <strong>Active</strong>.</li>
            <li>Is their status <strong>Invited</strong>? It’s an old account with no password. On the client’s page, press <strong>Edit login</strong> and set one.</li>
            <li>Did they enter the wrong password 5 times? Sign-in pauses for 15 minutes.</li>
            <li>Did you change their email or password? They’re signed out and must use the new details.</li>
            <li>Forgot the password? See <a href="#admin-forgot-password">A client admin forgot their password</a>.</li>
          </ul>
        ),
      },
      {
        id: 'admin-forgot-password',
        q: 'A client admin forgot their password.',
        a: (
          <ol>
            <li>Go to <Link href="/console/clients">Clients</Link> and open the client.</li>
            <li>In <strong>Client admins</strong>, press <strong>Edit login</strong> on their row.</li>
            <li>Fill in <strong>New password</strong> and <strong>Confirm password</strong>, then press <strong>Save</strong>.</li>
            <li>Share the new password with them in a safe way. Or, if email is set up, they can press <strong>Forgot password?</strong> on the sign-in page.</li>
          </ol>
        ),
      },
      {
        id: 'station-revoked',
        q: 'The station says “This station is turned off”.',
        a: <p>The station was revoked, so its token no longer works. Add the PC again under <strong>Stations</strong> → <strong>Add station</strong>, then paste the new token in <strong>New station token</strong> and press <strong>Connect station</strong>.</p>,
      },
      {
        id: 'no-batches',
        q: 'No batches show in the station.',
        a: (
          <ul>
            <li>Only batches with tags left to encode are listed. A finished batch disappears.</li>
            <li>The client hasn’t made a batch yet. Their admin creates it under <strong>Batches</strong> in their dashboard.</li>
            <li>The client is paused. Its batches are hidden until you set it back to Active.</li>
          </ul>
        ),
      },
      {
        id: 'lost-token',
        q: 'I lost the station token.',
        a: <p>Tokens are shown only once and can’t be shown again. Revoke the old station and add a new one to get a new token.</p>,
      },
      {
        id: 'operator-code',
        q: 'An operator lost their phone and can’t enter the 6-digit code.',
        a: <p>On <strong>iinovon team</strong>, press the <strong>Reset two-factor</strong> button on their row. At their next console sign-in they set it up again and get new recovery codes.</p>,
      },
      {
        id: 'test-email-fails',
        q: 'The test email fails.',
        a: (
          <ul>
            <li>Read the error: it’s the mail server’s own message.</li>
            <li>Check that <strong>Security</strong> and <strong>Port</strong> match: STARTTLS with 587, or SSL/TLS with 465.</li>
            <li>For Gmail, use an app password, not your normal password.</li>
            <li>Check that <strong>From email</strong> is an address the server is allowed to send from.</li>
            <li>If the test says it was sent but nothing arrives, check the spam folder.</li>
          </ul>
        ),
      },
      {
        id: 'emails-not-arriving',
        q: 'Reset links or alert emails never arrive.',
        a: <p>Open <strong>Email settings</strong>. If <strong>Send emails</strong> is off, emails wait in the outbox. Turn it on, send a test and save.</p>,
      },
      {
        id: 'change-code',
        q: 'I can’t change a client’s code.',
        a: <p>The code is written into every tag, so it locks once the client has tags. You can still rename the brand.</p>,
      },
      {
        id: 'restore-fails',
        q: 'Restoring a backup from another server fails.',
        a: <p>A backup only restores on a server with the same KMS_MASTER_KEY and SECRETS_KEY in its .env file. Copy those values across first.</p>,
      },
      {
        id: 'scheduled-backup-missing',
        q: 'A scheduled backup didn’t run.',
        a: <p>Schedules run inside the API server, so it has to be running at the set time (Pakistan time). Check the schedule is on, then look for a Failed entry in the backup history.</p>,
      },
    ],
  },
];

/* ------------------------------------------------------------------ page */

export function HelpGuide() {
  return (
    <HelpPage
      description="How to run TRUTAG Signal as a Super Admin, step by step: clients, stations, the team, email, backups and the audit trail."
      sections={SECTIONS}
      searchPlaceholder="Search the guide, like backup, token or pause"
      noResultsHint="Try another word, like client, station, email or restore."
    />
  );
}
