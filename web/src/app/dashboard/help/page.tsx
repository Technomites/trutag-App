'use client';
/** Help guide for client users: how to use every dashboard page, step by step. Search filters sections and FAQ answers. */
import { useMemo } from 'react';
import { type Module } from '@/lib/types';
import { Banner, StatusPill } from '@/ui';
import { useMe } from '@/ui/shells/DashboardShell';
import { HelpPage, HelpTerms, type HelpFaq, type HelpSectionData } from '@/app/_help/HelpLayout';

/* ------------------------------------------------------------------ data */

interface SectionLink { href: string; label: string; module?: Module }
/** Pages this section is about. A section is marked locked when the role can open none of them. */
type Section = Omit<HelpSectionData, 'links' | 'locked' | 'faqs'> & { links?: SectionLink[]; faqs?: HelpFaq[] };

const SECTIONS: Section[] = [
  {
    id: 'quick-start',
    title: 'Quick start',
    icon: 'check-circle',
    body: (
      <>
        <p>From nothing to a protected product in seven steps. Each step has its own section below.</p>
        <ol>
          <li>
            <strong>Create a key batch.</strong> Go to <strong>Key batches</strong> and press <strong>New key batch</strong>. Give it a short code and pick the label type.
          </li>
          <li>
            <strong>Add your products.</strong> Go to <strong>Products</strong> and press <strong>New product</strong>. Fill in the name and SKU, then the
            {' '}<strong>Details customers see</strong>. These show on the customer’s phone after a genuine tap.
          </li>
          <li>
            <strong>Create a batch.</strong> Go to <strong>Batches</strong> and press <strong>New batch</strong>. Choose the product and the key batch, and enter the quantity.
            Serial numbers are given out automatically.
          </li>
          <li>
            <strong>iinovon encodes the tags.</strong> iinovon writes each tag at its Encoding Station. You don’t need to do anything. Watch the
            {' '}<strong>Encoded</strong> column on Batches go up.
          </li>
          <li><strong>Put the tags on your products</strong> or their packs.</li>
          <li>
            <strong>Customers tap with their phone.</strong> No app is needed. They hold the phone near the tag and see <strong>Genuine</strong> and your product details.
          </li>
          <li>
            <strong>Keep an eye on it.</strong> Check <strong>Overview</strong> for totals, <strong>Scans</strong> for every tap and <strong>Alerts</strong> for anything suspicious.
          </li>
        </ol>
      </>
    ),
  },
  {
    id: 'sign-in',
    title: 'Signing in & My profile',
    icon: 'profile',
    links: [{ href: '/dashboard/profile', label: 'Open My profile' }],
    body: (
      <>
        <h3>Signing in</h3>
        <p>
          You sign in with your email and password. There are no codes or apps. A Client admin creates your account and gives you your first password.
          Change it to your own as soon as you can.
        </p>
        <p>
          After 5 wrong passwords in a row, sign-in pauses for 15 minutes. You stay signed in for the time your Client admin set in Client settings
          (1, 8 or 24 hours), then you sign in again.
        </p>
        <h3>Forgot your password</h3>
        <ol>
          <li>On the sign-in page, press <strong>Forgot password?</strong> next to the password box.</li>
          <li>Enter your email. We email you a link.</li>
          <li>Open the link and choose a new password. The link works once, for 30 minutes.</li>
        </ol>
        <p>You can also ask a Client admin to set a new password for you.</p>
        <h3>Change your password</h3>
        <ol>
          <li>Open <strong>My profile</strong> in the sidebar, under <strong>Admin</strong>. Or press your name at the bottom of the sidebar and choose <strong>My profile</strong>.</li>
          <li>In <strong>Change password</strong>, enter your <strong>Current password</strong>, then the <strong>New password</strong> twice.</li>
          <li>Press <strong>Change password</strong>. You stay signed in here, but you’re signed out on every other device. We email you to confirm.</li>
        </ol>
        <p>
          A password needs at least 12 characters, with an upper-case letter, a lower-case letter, a number and a symbol. The checklist under the box
          ticks each rule as you type.
        </p>
        <h3>Your details and history</h3>
        <ul>
          <li><strong>Details:</strong> change your <strong>Full name</strong> and <strong>Phone</strong>. Your email is fixed. To change it, ask a Client admin.</li>
          <li><strong>Password changes:</strong> when your password was changed, and how. Passwords themselves are never shown to anyone.</li>
          <li><strong>Recent sign-ins:</strong> every sign-in, with the result, device and IP address. If you don’t recognise one, change your password.</li>
          <li>
            <strong>Where you’re signed in:</strong> your active sessions. Press <strong>Sign out of other devices</strong> to end every session except this one.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: 'overview',
    title: 'Overview',
    icon: 'overview',
    links: [{ href: '/dashboard/overview', label: 'Open Overview', module: 'overview' }],
    body: (
      <>
        <p>Your home page. It shows how your tags are doing at a glance.</p>
        <ul>
          <li>
            <strong>Period:</strong> switch between <strong>7 days</strong>, <strong>30 days</strong> and <strong>90 days</strong> at the top right.
            The totals follow the period you pick.
          </li>
          <li><strong>Tags in use:</strong> how many of your tags are encoded, and in how many batches.</li>
          <li><strong>Taps:</strong> every customer tap in the period. The bar splits them into genuine, not genuine and link already used.</li>
          <li><strong>Not genuine:</strong> taps that failed the check, with the time of the latest one. It turns red when there are any.</li>
        </ul>
        <h3>Needs a look</h3>
        <p>
          When there are open alerts, a <strong>Needs a look</strong> box shows how many. Press <strong>Open alerts</strong> to check them one by one,
          or <strong>Mark all checked</strong> if you have already looked into them.
        </p>
        <h3>Live taps</h3>
        <p>
          The latest taps, newest first, with the time, tag, product, tap count and result. The list refreshes by itself every 15 seconds while the
          page is open. Press <strong>All scans</strong> to see the full history.
        </p>
      </>
    ),
  },
  {
    id: 'products',
    title: 'Products',
    icon: 'products',
    links: [{ href: '/dashboard/products', label: 'Open Products', module: 'products' }],
    body: (
      <>
        <p>A product is what a customer sees after a genuine tap. You need at least one before you can make a batch.</p>
        <h3>Add a product</h3>
        <ol>
          <li>Go to <strong>Products</strong> and press <strong>New product</strong>.</li>
          <li>Enter the <strong>Name</strong> and the <strong>SKU</strong> (your own product code). Both are required. Each SKU can only be used once.</li>
          <li>
            Optional: the <strong>GTIN</strong> (the number under a GS1 barcode, 8, 12, 13 or 14 digits), a <strong>Category</strong> from your list, and a
            {' '}<strong>Product web address</strong>. The web address adds a “More about this product” link to the Genuine page.
          </li>
          <li>
            Under <strong>Details customers see</strong>, add up to 8 label and value pairs, like Material and Steel. Press <strong>Add detail</strong> for
            another row. Use the arrows to change the order.
          </li>
          <li>
            Check the <strong>On a customer’s phone</strong> preview on the right. Switch it between Genuine and Not genuine to see both pages.
          </li>
          <li>Press <strong>Create product</strong>.</li>
        </ol>
        <h3>Edit, duplicate or delete</h3>
        <ul>
          <li>Open a product to edit it, then press <strong>Save product</strong>. Changes show to customers on their next tap.</li>
          <li><strong>Duplicate product</strong> (the copy button at the end of its row) copies a product. Give the copy its own SKU.</li>
          <li><strong>Delete</strong> only works for a product with no batches or tags. Once tags exist, the product stays so those tags keep working.</li>
        </ul>
        <p>Search by name, SKU or GTIN. Filters cover category, GTIN set or not, and a minimum number of tags or taps.</p>
      </>
    ),
  },
  {
    id: 'product-categories',
    title: 'Product categories',
    icon: 'products',
    links: [{ href: '/dashboard/products/categories', label: 'Open Categories', module: 'products' }],
    body: (
      <>
        <p>
          Categories group your products, like Footwear or Men · Kurta. They are your own list: you pick one on the product form, and you filter the
          products list by them. Customers don’t see categories.
        </p>
        <h3>Add a category</h3>
        <ul>
          <li>Go to <strong>Products</strong>, open the <strong>Categories</strong> tab and press <strong>New category</strong>. Enter a name and, if you like, a short description.</li>
          <li>Or, on the product form, press <strong>+ New category</strong> under Category. The new category is picked for that product straight away.</li>
          <li>Each name can only be used once. Capital letters don’t count as different, so Shoes and shoes are the same.</li>
        </ul>
        <h3>Edit, view or delete</h3>
        <ul>
          <li><strong>Edit category</strong> changes its name or description. Every product in it shows the new name.</li>
          <li><strong>View products</strong>, or the number in the Products column, opens the products list filtered to that category.</li>
          <li>
            <strong>Delete category</strong> asks where its products should go: another category or No category. They move first, then the category is
            deleted. Moving products needs a role that can edit products.
          </li>
        </ul>
        <p>Categories use the Products permissions: view to see them, create, edit and delete to change them. You can download the list as a CSV.</p>
      </>
    ),
  },
  {
    id: 'batches',
    title: 'Batches & serials',
    icon: 'batches',
    links: [{ href: '/dashboard/batches', label: 'Open Batches', module: 'batches' }],
    body: (
      <>
        <p>A batch is one production run of one product. Each tag in it gets its own serial number, like IIN-000001.</p>
        <h3>Create a batch</h3>
        <ol>
          <li>Go to <strong>Batches</strong> and press <strong>New batch</strong>. You can also press <strong>New batch</strong> on the Overview.</li>
          <li>Choose the <strong>Product</strong> and the <strong>Key batch</strong>. Full key batches are not offered.</li>
          <li>Enter a <strong>Batch code</strong> (your own name for the run) and the <strong>Quantity</strong> of tags.</li>
          <li>
            Check the <strong>Serial prefix</strong> (it starts as your client code) and the <strong>Made on</strong> date. The line at the top shows the
            exact serial range, for example “Serials IIN-000001 to IIN-000500”.
          </li>
          <li>Press <strong>Create</strong>. The batch is ready for iinovon to encode.</li>
        </ol>
        <p>Serials are given out automatically. Each new batch carries on from the last serial used with that prefix, so serials never repeat.</p>
        <h3>Follow the encoding</h3>
        <p>
          The <strong>Encoded</strong> column shows how many tags iinovon has written so far, like 120/500. It fills up as the Encoding Station works
          through the batch. Encoded tags appear on the Tags page.
        </p>
        <h3>Download serials</h3>
        <p>
          Press <strong>Download serials</strong> on a batch row for a CSV of every serial in it, with each tag’s UID once it’s encoded.
          The download is recorded in the audit trail.
        </p>
        <h3>Edit or delete a batch</h3>
        <ul>
          <li><strong>Edit batch</strong> (the pencil button at the end of its row): before any tag is encoded, you can change the product and the date. After that, only the date.</li>
          <li>To change the quantity, delete the batch and create it again.</li>
          <li><strong>Delete batch</strong> only works while none of its tags are encoded. Its serials become free for the next batch.</li>
        </ul>
      </>
    ),
  },
  {
    id: 'tags',
    title: 'Tags',
    icon: 'tags',
    links: [{ href: '/dashboard/tags', label: 'Open Tags', module: 'tags' }],
    body: (
      <>
        <p>Every encoded tag, newest first. A tag appears here as soon as iinovon encodes it.</p>
        <h3>Find a tag</h3>
        <ol>
          <li>Go to <strong>Tags</strong>.</li>
          <li>Type the serial (like IIN-000123) or the chip’s UID in the search box.</li>
          <li>Press the serial to open the tag.</li>
        </ol>
        <p>Filters cover batch, status (Active or Void), warranty, a minimum number of taps, and the first tap date.</p>
        <h3>What a tag shows</h3>
        <ul>
          <li>Its <strong>UID</strong>, <strong>Batch</strong>, when it was <strong>Encoded</strong>, its number of <strong>Taps</strong> and its <strong>First tap</strong>.</li>
          <li><strong>Warranty:</strong> if the customer registered a warranty, their name, mobile, city, shop and purchase date.</li>
          <li>
            <strong>Taps on this tag:</strong> every tap with its time, counter, result and place. Press
            {' '}<strong>Download tap history</strong> at the top of the page for a CSV.
          </li>
        </ul>
        <h3>Void a tag</h3>
        <p>Void a tag that was lost, stolen, damaged or put on the wrong item.</p>
        <ol>
          <li>Open the tag and press <strong>Mark tag void…</strong>.</li>
          <li>Confirm with <strong>Mark void</strong>.</li>
        </ol>
        <p>
          From then on, anyone who taps it sees <strong>Not genuine</strong>, and each tap raises an alert. Its past taps stay in the history.
          Voiding can’t be undone.
        </p>
      </>
    ),
  },
  {
    id: 'scans',
    title: 'Scans & tap results',
    icon: 'scans',
    links: [{ href: '/dashboard/scans', label: 'Open Scans', module: 'scans' }],
    body: (
      <>
        <p>Every tap on every one of your tags, newest first, with when, which tag, the result and roughly where.</p>
        <h3>The three results</h3>
        <HelpTerms items={[
          [<><StatusPill status="genuine" tip="">Genuine</StatusPill></>, <>The tag is one of yours and the tap is fresh. The customer sees your product and its details.</>],
          [<><StatusPill status="not_genuine" tip="">Not genuine</StatusPill></>, <>The check failed. The link wasn’t made by a TRUTAG tag, it was damaged, or the tag was voided. The customer sees no product details and can report where they found it.</>],
          [<><StatusPill status="link_used" tip="">Link already used</StatusPill></>, <>Someone opened a link that was used before, for example a copied, shared or bookmarked link. The customer is asked to tap the tag itself. A copied link can’t prove anything, so it never shows Genuine.</>],
        ]} />
        <h3>What the counter means</h3>
        <p>
          Each tag has a counter inside its chip. Every tap adds 1 and creates a new, one-time link. TRUTAG remembers the highest counter it has seen
          for each tag. A link with the same or a lower counter has been used before, so it shows <strong>Link already used</strong>.
        </p>
        <p>
          On Overview the counter shows as “tap 12”, and on a tag’s page in the <strong>Counter</strong> column. When a tap fails, the
          {' '}<strong>Detail</strong> column on Scans says why.
        </p>
        <h3>Search and download</h3>
        <p>
          Search by tag, detail or key batch. Filter by result, batch and scan date. Press <strong>Download CSV</strong> to export what you see.
        </p>
      </>
    ),
  },
  {
    id: 'alerts',
    title: 'Alerts',
    icon: 'alerts',
    links: [{ href: '/dashboard/alerts', label: 'Open Alerts', module: 'alerts' }],
    body: (
      <>
        <p>An alert is a tap that needs a person to look at it.</p>
        <h3>What raises an alert</h3>
        <ul>
          <li>Every <strong>Not genuine</strong> tap, including taps on a voided tag.</li>
          <li>Every <strong>Link already used</strong> tap.</li>
        </ul>
        <p>The number of open alerts shows next to Alerts in the sidebar.</p>
        <h3>Check an alert</h3>
        <ol>
          <li>Go to <strong>Alerts</strong>. The <strong>Open</strong> tab lists what still needs a look.</li>
          <li>Press <strong>View scan</strong> to see the tap, its tag and where it happened.</li>
          <li>When you’re done, press <strong>Mark checked</strong>. The alert moves to the <strong>Checked</strong> tab with your name and the time.</li>
        </ol>
        <p>
          To check several at once, tick them (or <strong>Select all</strong>) and press <strong>Mark checked</strong>. <strong>Mark all checked</strong>
          {' '}at the top clears every open alert.
        </p>
        <h3>Email alerts</h3>
        <p>
          In <strong>Client settings</strong>, add the addresses under <strong>Email alerts to</strong> and turn on <strong>Email me for every Not genuine tap</strong>.
          Each Not genuine tap then sends an email with a link to Alerts. Link already used taps are not emailed, but they still show in Alerts.
        </p>
      </>
    ),
  },
  {
    id: 'key-batches',
    title: 'Key batches',
    icon: 'key',
    links: [{ href: '/dashboard/key-batches', label: 'Open Key batches', module: 'key_batches' }],
    body: (
      <>
        <p>
          A key batch is a set of secret keys that sign your tags. Each tag gets its own keys, made from the key batch. That is how TRUTAG can tell a
          real tag from a copy.
        </p>
        <p>
          Keys are made on the server and never leave it. Nobody can download them, including you. The Encoding Station asks for one tag’s keys at a
          time, and iinovon logs every request.
        </p>
        <h3>Create a key batch</h3>
        <ol>
          <li>Go to <strong>Key batches</strong> and press <strong>New key batch</strong>.</li>
          <li>Enter a <strong>Key batch code</strong>: 2 to 12 letters or digits, no spaces. It goes into every tag’s link, so keep it short.</li>
          <li>Pick the <strong>Label type</strong> (see below).</li>
          <li>Press <strong>Create key batch</strong>.</li>
        </ol>
        <h3>Label types</h3>
        <HelpTerms items={[
          [<>Plain label</>, <>NTAG 424 DNA. A sticker label for the product or its box.</>],
          [<>TagTamper seal loop</>, <>NTAG 424 DNA TagTamper. A seal with a loop that shows when the pack has been opened.</>],
        ]} />
        <h3>Capacity</h3>
        <p>
          One key batch holds up to 10,000 tags. <strong>Tags used</strong> shows how many are taken, like “2,400 of 10,000”. The bar turns amber at
          90%. A <strong>Full</strong> key batch can’t be chosen for a new batch, so create another one.
        </p>
      </>
    ),
  },
  {
    id: 'users',
    title: 'Users & roles',
    icon: 'users',
    links: [
      { href: '/dashboard/users', label: 'Open Users', module: 'users' },
      { href: '/dashboard/users/roles', label: 'Open Roles', module: 'roles' },
    ],
    body: (
      <>
        <p>Users are the people who can sign in to your dashboard. Each user has one role, which decides what they can see and do.</p>
        <h3>Add a user</h3>
        <ol>
          <li>Go to <strong>Users</strong> and press <strong>Add user</strong>.</li>
          <li>Enter their <strong>Full name</strong> and <strong>Email</strong>. They sign in with this email. <strong>Phone</strong> is optional.</li>
          <li>Set a <strong>Password</strong> and type it again in <strong>Confirm password</strong>.</li>
          <li>Choose a <strong>Role</strong>.</li>
          <li>Press <strong>Create user</strong>. They can sign in right away.</li>
        </ol>
        <p>
          No email is sent. Share the password with them yourself, in a safe way. They can change it later from My profile.
        </p>
        <h3>Manage a user</h3>
        <p>Use the buttons at the end of each row on Users (hover one to see what it does), or open the user and use the buttons at the top.</p>
        <ul>
          <li><strong>Edit:</strong> change their name, phone or sign-in email. To give them a new password, fill in <strong>New password</strong>. Leave it empty to keep the old one. A new email or password signs them out everywhere.</li>
          <li><strong>Change role:</strong> they see the change the next time a page loads.</li>
          <li><strong>Deactivate:</strong> for people who have left. They’re signed out and can’t sign in. Their past actions stay in the logs.</li>
          <li><strong>Activate:</strong> lets a deactivated user sign in again with their current password.</li>
          <li><strong>Unlock now:</strong> for a user locked after 5 wrong passwords.</li>
          <li><strong>Sign out of all devices:</strong> ends every session. Their password doesn’t change.</li>
          <li><strong>Delete user:</strong> removes the account for good. Type their email to confirm. Their name stays in the audit trail, marked as deleted.</li>
        </ul>
        <p>
          A user’s page also shows their <strong>Active sessions</strong>, <strong>Recent sign-ins</strong>, <strong>Password changes</strong> and recent activity.
        </p>
        <h3>Change a user’s email</h3>
        <ol>
          <li>Go to <strong>Users</strong>. Press the pencil button on their row, or open the user and press <strong>Edit</strong>.</li>
          <li>Type the new address in <strong>Email</strong>. They sign in with it from now on.</li>
          <li>Press <strong>Save</strong>. They’re signed out everywhere and must sign in with the new email.</li>
          <li>No email is sent. Tell them yourself.</li>
        </ol>
        <p>You can’t change your own email. Ask another Client admin to do it.</p>
        <h3>Rules that protect your account</h3>
        <ul>
          <li>You can’t change your own role or email, deactivate or delete yourself. Another Client admin has to.</li>
          <li>At least one Client admin must remain. The last one can’t be removed.</li>
          <li>Only a Client admin can make someone a Client admin.</li>
        </ul>
        <h3>Roles</h3>
        <p>Open the <strong>Roles</strong> tab on the Users page. There are four built-in roles:</p>
        <HelpTerms items={[
          [<>Client admin</>, <>Everything in the dashboard. Manages users, roles and key batches. Can’t be changed or deleted.</>],
          [<>Manager</>, <>Products, batches, tags, scans and alerts. Manages users and settings.</>],
          [<>Staff</>, <>Overview, products, batches, tags, scans and alerts. Edits products and creates batches.</>],
          [<>Read-only</>, <>Looks at overview, products, batches, tags, scans and alerts. Can’t change anything.</>],
        ]} />
        <h3>Make a custom role</h3>
        <ol>
          <li>On the Roles tab, press <strong>New role</strong>. Or use <strong>Duplicate</strong> on an existing role to start from a copy.</li>
          <li>Enter a <strong>Role name</strong> and an optional <strong>Description</strong>.</li>
          <li>
            Under <strong>Data this role can see</strong>, choose <strong>All of this client’s data</strong> or <strong>Only records they created</strong>.
          </li>
          <li>
            In <strong>Permissions</strong>, tick what the role can do in each area: View, Create, Edit, Delete, Approve or Export. Ticking any of them
            also ticks View. Areas without View are hidden from the sidebar.
          </li>
          <li>Press <strong>Review and save</strong>, check the summary, and save.</li>
        </ol>
        <p>
          Nobody can add access to their own role. A role can only be deleted when nobody has it, and built-in roles can’t be deleted.
        </p>
      </>
    ),
  },
  {
    id: 'settings',
    title: 'Client settings',
    icon: 'settings',
    links: [{ href: '/dashboard/profile/settings', label: 'Open Client settings', module: 'settings' }],
    body: (
      <>
        <p>
          Settings for your whole company. Open <strong>My profile</strong> and choose the <strong>Client settings</strong> tab. Changes apply to every
          product. Press <strong>Save changes</strong> in the bar at the bottom when you’re done.
        </p>
        <HelpTerms items={[
          [<>Branding</>, <>Your logo and colour on the verify page. iinovon sets these. To change them, contact iinovon.</>],
          [<>Show Register warranty button</>, <>Lets customers register a warranty from the Genuine page. Registrations show on the tag’s page.</>],
          [<>Show the number of taps so far</>, <>Shows customers how many times the tag has been tapped.</>],
          [<>WhatsApp number for customers</>, <>Your support WhatsApp. It shows on the Contact page and on Not genuine results.</>],
          [<>Email alerts to</>, <>Up to 10 addresses that get alert emails. Press <strong>Add email</strong> for another.</>],
          [<>Email me for every Not genuine tap</>, <>Sends an email to those addresses for each Not genuine tap.</>],
          [<>Daily summary at 9:00 (Pakistan time)</>, <>One email each morning with yesterday’s genuine, not genuine and link already used taps.</>],
          [<>Sign out after</>, <>How long people stay signed in: 1, 8 or 24 hours.</>],
        ]} />
        <h3>Data backup</h3>
        <p>
          If iinovon has allowed it for your company, a <strong>Data backup</strong> card appears at the bottom. Press <strong>Download backup</strong>
          {' '}for a ZIP of CSV files with your products, batches, tags, scans, alerts, users and audit trail. Passwords and keys are never included.
          Chrome and Edge first ask where to save the file. Other browsers save it to their downloads folder.
          The card lists previous downloads. If you don’t see the card, iinovon hasn’t turned it on, or your role can’t edit settings.
        </p>
      </>
    ),
  },
  {
    id: 'audit',
    title: 'Audit trail',
    icon: 'audit',
    links: [{ href: '/dashboard/audit', label: 'Open Audit trail', module: 'audit' }],
    body: (
      <>
        <p>
          A record of every sign-in, change and export in your dashboard: who did it, what changed, when and from where. Nobody can edit or delete an
          entry, not even a Client admin or iinovon staff.
        </p>
        <ol>
          <li>Go to <strong>Audit trail</strong>.</li>
          <li>Search by record, person or detail. Filter by <strong>Person</strong>, <strong>Action</strong>, <strong>Area</strong>, <strong>Result</strong> or date.</li>
          <li>Press an entry to open it. Changes show the value before and after.</li>
        </ol>
        <p>Press <strong>Export CSV</strong> to download the entries. The export itself is logged too.</p>
      </>
    ),
  },
  {
    id: 'faq',
    title: 'FAQ & troubleshooting',
    icon: 'help',
    faqs: [
      {
        id: 'link-already-used',
        q: 'A customer sees “Link already used”. What do I tell them?',
        a: (
          <>
            <p>
              Ask them to hold their phone to the tag itself and tap again. They most likely opened a saved, shared or copied link, or went back to an
              old page. A fresh tap makes a new link and shows Genuine.
            </p>
            <p>If a fresh tap still shows it, the link may have been copied onto a fake product. Check the alert and the tag’s tap history.</p>
          </>
        ),
      },
      {
        id: 'not-genuine-on-our-product',
        q: 'A customer sees “Not genuine” on a product we sold. Why?',
        a: (
          <p>
            Find the tap in <strong>Alerts</strong> and press <strong>View scan</strong>. The <strong>Detail</strong> column says why, for example the tag
            was voided or the link was damaged. If the tag was voided by mistake, it can’t be restored. Replace the tag.
          </p>
        ),
      },
      {
        id: 'user-locked-out',
        q: 'A user is locked out after 5 wrong passwords.',
        a: (
          <p>
            Sign-in pauses for 15 minutes. They can wait, or use <strong>Forgot password?</strong> on the sign-in page to set a new one. A Client admin
            can also open the user on <strong>Users</strong> and press <strong>Unlock now</strong>.
          </p>
        ),
      },
      {
        id: 'forgot-password',
        q: 'Someone forgot their password.',
        a: (
          <p>
            Ask a Client admin to open the user on <strong>Users</strong>, press <strong>Edit</strong>, fill in <strong>New password</strong> and share it
            with them. Or, if email is set up, they press <strong>Forgot password?</strong> on the sign-in page and follow the emailed link within 30 minutes.
          </p>
        ),
      },
      {
        id: 'batch-not-at-station',
        q: 'Our batch doesn’t appear at the Encoding Station.',
        a: (
          <ul>
            <li>Check that it’s on your <strong>Batches</strong> page. A batch shows at the station only after you press <strong>Create</strong>.</li>
            <li>Check the <strong>Encoded</strong> column. A batch that is fully encoded (for example 500/500) leaves the station’s list.</li>
            <li>Ask iinovon to refresh the station’s batch list. If your company’s account with iinovon is paused, no batches show.</li>
          </ul>
        ),
      },
      {
        id: 'cant-see-pages',
        q: 'Why can’t I see Client settings, or other pages?',
        a: (
          <p>
            Your role doesn’t include that page. The <strong>Client settings</strong> tab only shows for roles that can view settings, and pages your role
            can’t view are hidden from the sidebar. Ask a Client admin to change your role or its permissions.
          </p>
        ),
      },
      {
        id: 'no-key-batch',
        q: 'I can’t choose a key batch when I make a batch.',
        a: (
          <p>
            You have no key batch yet, or every key batch is full (10,000 tags). Create one under <strong>Key batches</strong> with
            {' '}<strong>New key batch</strong>, then try again.
          </p>
        ),
      },
      {
        id: 'cant-delete',
        q: 'Why can’t I delete a product or a batch?',
        a: (
          <p>
            A product can only be deleted when it has no batches or tags. A batch can only be deleted while none of its tags are encoded. This keeps
            tags in the field working. You can still edit them.
          </p>
        ),
      },
      {
        id: 'own-role',
        q: 'Why can’t I change my own role or delete myself?',
        a: (
          <p>
            So nobody can give themselves more access, or leave the company without an admin. Another Client admin has to do it. At least one Client
            admin must always remain.
          </p>
        ),
      },
      {
        id: 'download-keys',
        q: 'Can I download our keys or put them on another system?',
        a: <p>No. Keys never leave the server. The Encoding Station asks for one tag’s keys at a time, and every request is logged.</p>,
      },
    ],
  },
];

/* ------------------------------------------------------------------ page */

export default function HelpGuidePage() {
  const { me, can } = useMe();
  const firstName = me.name.split(/\s+/)[0] || me.name;

  // Only offer "Open" links the role can use; mark sections whose pages it can't open at all.
  const sections = useMemo<HelpSectionData[]>(() => SECTIONS.map((sec) => {
    const links = (sec.links ?? []).filter((l) => !l.module || can(l.module));
    return {
      ...sec,
      links: links.map(({ href, label }) => ({ href, label })),
      locked: !!sec.links?.length && links.length === 0,
    };
  }), [can]);

  return (
    <HelpPage
      description={`How to use TRUTAG for ${me.client.name}, step by step.`}
      intro={(
        <Banner tone="info" title={`Hi ${firstName}.`}>
          This guide covers every page of the {me.client.name} dashboard. You’re signed in as {me.role.name}. Pages your role can’t open are marked,
          but you can still read how they work.
        </Banner>
      )}
      sections={sections}
      searchPlaceholder="Search, like void, password or alert"
      noResultsHint="Try another word, like batch, tag, password or alert."
    />
  );
}
