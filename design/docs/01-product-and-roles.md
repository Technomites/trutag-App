# 01 · Product, apps and roles

## What TRUTAG Signal does

Brands put a secure NFC tag (NTAG 424 DNA) on each product. When a customer taps the tag with a phone, the tag produces a one-time signed link (SUN message with a tap counter and a CMAC). The server checks it and shows **Genuine**, **Not genuine** or **Link already used**. iinovon runs the platform, onboards each brand as a *client*, and encodes the tags at its own encoding stations.

## The four apps

| App | Who uses it | Where it runs | Prototype |
|---|---|---|---|
| **Super Admin console** | iinovon staff with role *Super Admin* | Web, desktop first | `TRUTAG Signal - Super Admin.html` |
| **Client admin dashboard** | People at each brand (Client admin, Manager, Staff, Read-only) | Web, desktop first, works on phone | `TRUTAG Signal - Admin.html` |
| **Customer pages** | Anyone who taps a tag | Phone browser, no app, no sign-in | `TRUTAG Signal - Public pages.html` |
| **Encoding station** | iinovon staff with role *Operator* | Web app on a factory PC with a USB NFC reader (ACR122U) | `TRUTAG Signal - Encoding station.html` |

The four apps share one design system and one backend. They are separate front ends with separate sign-in.

## Tenancy

- One **client** = one brand. Every product, batch, tag, scan, alert, user, role, key batch and audit entry belongs to exactly one client.
- A client user can only ever see their own client’s data. There is no client switcher in the client dashboard.
- iinovon staff are not client users. They live in a separate staff table and sign in to the console.

## Roles

### iinovon staff (console and station)

| Role | Can do | Can’t do |
|---|---|---|
| **Super Admin** | Onboard clients; set each client’s logo and colour; invite and manage client admins; open any client’s dashboard with full access (logged); manage stations; manage the iinovon team; read the console audit trail | Change own role, deactivate or delete self |
| **Operator** | Sign in at a registered station and encode tags for any client’s batch | Sign in to the console |

### Client users (client dashboard)

Permissions are a matrix of **module × action**. Built-in roles:

| Role | Summary | Editable |
|---|---|---|
| **Client admin** | Everything in this client’s dashboard; manages users, roles and key batches | Locked: can’t be limited or deleted. At least one active Client admin must exist. |
| **Manager** | Products, batches, tags, scans, alerts, users and settings; can only *view* roles | Yes |
| **Staff** | Overview, products, batches, tags, scans and alerts; edits products and creates batches; no admin pages | Yes |
| **Read-only** | Views overview, products, batches, tags, scans, alerts | Yes |

Client admins can create custom roles.

### Permission matrix (modules and actions)

| Module | Actions |
|---|---|
| Overview | View, Export |
| Products | View, Create, Edit, Delete, Export |
| Batches | View, Create, Edit, Delete, Export |
| Tags | View, Edit (= mark a tag void), Export |
| Scans | View, Export |
| Alerts | View, Approve (= mark as checked), Export |
| Users | View, Create, Edit, Delete, Export |
| Roles | View, Create, Edit, Delete |
| Key batches | View, Create, Export |
| Settings | View, Edit |
| Audit trail | View, Export |

**Data scope** per role: *All of this client’s data* (default) or *Only records they created*.

Rules:
- A page whose module the user can’t View is **not in the sidebar**. Opening its URL shows the No access screen and writes an audit entry.
- Buttons for actions the role lacks are hidden, not just disabled.
- Enforce every permission on the server. The UI hiding is only for clarity.

## Branding (theme)

- Only a Super Admin sets a client’s **logo** and **brand colour**: in the onboarding wizard (step 2, optional) and later on the client page.
- The client dashboard shows branding read-only in Settings with “Set by iinovon” and a support email.
- The brand colour is used on that client’s customer pages (result header, buttons). Text on it is black or white, whichever passes 4.5:1.
- Default theme is iinovon green `#66B846`.

## The 5 most important tasks per role

| Role | Tasks |
|---|---|
| Super Admin | Onboard a client · change a client’s theme · open a client’s dashboard to help · manage the iinovon team · check the console audit trail |
| Operator | Sign in at the station · load the right client’s batch · encode tags · set aside a bad tag · recover from reader or network loss, then finish the batch |
| Client admin | Read the overview and alerts · create a product and its batch · create a key batch · invite users and set roles · read the audit trail |
| Customer | Tap and read the result · register warranty · report a fake · learn how to check · understand a reused-link result |
