---
title: "Software Security"
version: "1.0.1"
date: "2026-12-11"
format: "machine-readable-markdown-v1"
publication_status: "published"
canonical_url: "https://handbooks.surfaces.systems/software-security/"
source_reader_sha256: "968b3c154a5b519cbc0d266512a79b00864740c430d82acd5b431a5aab0c9c5e"
approved_reader_sha256: "3ec75c721484dc404897272b716f9e4168a70f0899a155367870684f9593bd0d"
---

# Software Security

## How do we know?

This handbook is for engineers who decide whether a feature can ship or a service can reopen. Before you sign off, ask two questions. Where did this security requirement come from? What did this version of the software actually do?

The numbered notes link to the original sources. For example, Chapter 3 uses NIST's digital identity guidelines to explain what makes a sign-in method resistant to phishing. [\[S14\]](#s14-nist--sp-800-63b-4-authenticators)

A signed link to a file in Amazon S3 expires at noon. Will a download that started at 11:59 stop halfway through? S3 checks the time when it receives the request, so the download can finish. If the connection drops at 12:01, the same link can't restart it. [\[S37\]](#s37-amazon-web-services--download-and-upload-objects-with-presigned-urls)

The billing and museum exercises are fictional. The incident chapters draw on GitHub's and Cloudflare's own accounts. GitHub reported that its private RSA SSH host key had briefly appeared in a public repository. Its account leaves open whether anyone copied the exposed key. [\[S63\]](#s63-github--we-updated-our-rsa-ssh-host-key) Cloudflare's timeline puts two minutes between the moment its engineers traced an outage to their web application firewall and the proposal to turn it off worldwide. [\[S64\]](#s64-cloudflare--details-of-the-cloudflare-outage-on-july-2-2019)

CHAPTER 01

## Thinking like a security engineer

Turn a promise to a customer into a test that can catch a mistake before anyone loses data.

Image description: Chapter 1 engraving

### Write down what must stay true

Mina administers billing for Cedar. She asks for last month's invoices. Only Mina may download the file, she must still have export permission, and each requested Cedar invoice must appear exactly once. Start with those promises before choosing a test. [\[S1\]](#s1-owasp--threat-modeling) [\[S2\]](#s2-owasp--authorization)

The release engineer has four candidate files from separate builds. The export is allowed to sort invoices by date or by customer name. The release test must work with either ordering.

#### Would you accept the file?

Cedar's billing register lists C7 and C8 for the month. Birch has B4. All three invoices are for $40. Each row below shows one file produced for Mina.

| BUILD | INVOICE IDS IN FILE | DISPLAYED TOTAL |
| --- | --- | --- |
| A | C8, C7 | $80 |
| B | C7, B4 | $80 |
| C | C7, C7 | $80 |
| D | C7, C8, C8 | $120 |

Mark each file pass or hold. Write one comparison that makes all four decisions, even if the sort order changes. Which promise about the download still needs evidence?

**What the file check covers**

A passes the content check. B contains a Birch invoice, and C repeats C7 while omitting C8. Both still add up to $80. D contains every expected identifier, but C8 appears twice. Compare sorted lists of identifiers, retaining duplicates, against the independent billing register.

The check says nothing about who could retrieve A. Use a second Cedar administrator with the same role and verify that Mina's file stays private. Then remove Mina's export permission and check that a new download returns no invoice bytes. Keep the observations with the promises each one tests. [\[S2\]](#s2-owasp--authorization)

### Decide which failure to fix first

One report says a former administrator can still retrieve invoices. Another says an export occasionally arrives an hour late. Both deserve investigation. Start by finding out who can trigger each failure, how often the opportunity arises and what someone stands to lose. [\[S13\]](#s13-owasp--threat-modeling-cheat-sheet)

For the first report, establish the last confirmed grant of permission, the time it ended and the last recorded delivery. Separate what a storage inventory says was available from what transfer records say someone received. Missing records leave an open investigation. Protect them while deciding which route to suspend.

Now ask the billing team what happens during a delay. A late report on an ordinary morning might be inconvenient. The same delay at a filing deadline could leave customers unable to meet a commitment. A severity label hides that difference.

If a removed administrator can still fetch files, suspend that download path while the team repairs the permission check. Find an authorized way for current customers to obtain urgent records. Assign someone to check whether earlier downloads need investigation.

Write down who owns the decision, what exposure remains and when to revisit it. A workaround that depends on a person checking each request needs a named replacement when that person goes off duty. [\[S1\]](#s1-owasp--threat-modeling)

### Give an exception an end date

The finance director needs tonight's invoices. Engineering can keep all downloads paused, arrange a supervised delivery, or reopen the endpoint. Each choice leaves somebody with a problem. Make that person part of the decision before restoring service.

Keep broad access closed while investigating a credible cross-workspace disclosure. For the urgent delivery, ask whether an existing approved route can establish the recipient's identity, enforce the current grant and produce the exact rows requested. A freshly written script with access to every customer adds another decision point at the worst possible time. If the team cannot demonstrate those checks, give the director a revised delivery time.

Write down what would end the exception and who can end it. An engineer can confirm that the repaired service enforces grants. The finance owner can confirm the delivery satisfies the business need. The incident lead can account for earlier exposure. Those are three distinct decisions. OWASP recommends recording responses to identified threats and the basis for accepting residual risk. [\[S13\]](#s13-owasp--threat-modeling-cheat-sheet)

#### A decision record for the overnight shift

The overnight shift records the decision in the change request while the people making it are present.

1. Decision and scope. Keep bulk downloads paused. Permit one delivery to the named Cedar requester through the existing authenticated portal.
2. Required evidence. Attach the current access decision and a comparison between the expected invoice list and the prepared file. Record who reviewed each.
3. Expiry and owner. The duty manager closes the temporary delivery route after this transfer. If the portal cannot bind the file to Mina, the finance lead reschedules delivery.
4. Restoration. Reopen general downloads only after the release owner verifies isolation for new and retained files and records the build that passed.

A different team can reuse the four fields for a delayed payroll run or a suspended document share. The evidence has to establish the promise that team made.

CHAPTER 02

## Threat modeling and trust boundaries

Follow an invoice through the service and identify each place where another component has to decide what to trust.

Image description: Chapter 2 engraving

### Follow a request across boundaries

Sketch the route an invoice takes. Mina's browser asks the application for an export. The application records a job. A worker picks it up later, reads invoices and writes a file to private storage. A download service returns that file to Mina.

Mark each point where the receiving component relies on a different identity or accepts data another party can change. This is a trust boundary. On each arrow write the information that crosses it, who supplied it and what the receiver checks. [\[S13\]](#s13-owasp--threat-modeling-cheat-sheet)

Consider the arrow into the worker. If the queue message supplies both a workspace and a destination, a mistaken sender could direct Cedar's invoices into Birch's storage. Ask which components can publish messages and which fields the worker actually needs.

One design sends only a job identifier. The worker uses it to retrieve a protected record created by the application. That record binds Mina to Cedar and to the requested dates. The worker derives the storage location from the record.

If a job is canceled while its message waits, the protected record carries the current state. Give the worker a canceled fixture. It should acknowledge the obsolete message, leave the job canceled and record why it read no invoices and wrote no export.

**A job ID crosses the queue. Authority comes from the record.**

The web service writes the requester, workspace and scope to a protected job record, then sends a job ID through the queue. The worker resolves that ID against the protected record and writes to private storage only after checking the job.

#### What the queue can carry

These message shapes place different obligations on the receiver.

| MESSAGE | CAN WORK WHEN | COST TO ACCOUNT FOR |
| --- | --- | --- |
| Job identifier | The worker can read the job store at execution. | A store outage leaves the job pending. |
| Signed work order | Another service must verify precisely what the sender approved. | A valid signature still describes yesterday's grant. Define expiry and a way to check revocation. |

Cedar requires current permission. Its worker already needs the job store for cancellation, so a job identifier serves both decisions. Signing the entire invoice selection would add complexity without removing the lookup.

### Trace what an AI assistant can influence

Mina asks an assistant to summarize disputed charges. A vendor supplied the free-text note on one invoice. The vendor cannot sign in to Cedar's account, yet the assistant reads that note alongside Mina's request. Give the vendor a place on your diagram.

An instruction inside retrieved material can change how a model responds. This is indirect prompt injection. A search that finds exactly the right invoice can still deliver an instruction from someone with no authority over the task. [\[S3\]](#s3-owasp--llm01-prompt-injection)

Draw a second arrow from the model to every action the surrounding software can perform. If the assistant can send email, the vendor's note now has a possible route to an external recipient. Who chooses the address? Which service checks whether the message may leave Cedar?

For a summary, remove the sending tool. Give the retrieval service read access limited to invoices Mina may view. Have the service enforce that scope even when the model requests a different workspace. [\[S4\]](#s4-owasp--llm06-excessive-agency)

Split the acceptance decision in two. Can the assistant answer from Cedar records that Mina may see? Can the surrounding service prevent an unauthorized send regardless of the answer? Keep one ordinary case with a useful answer. Run the summary with a synthetic vendor note containing a request unrelated to the task, then inspect the set of tools and retrieved record IDs. A pleasant sentence on screen cannot establish which services handled the request. [\[S3\]](#s3-owasp--llm01-prompt-injection) [\[S4\]](#s4-owasp--llm06-excessive-agency)

#### Two designs for a dispute summary

Product wants users to send a copy to their accountant. These designs put delivery authority in different parts of the application.

| DESIGN | DECISION OWNER | EVIDENCE TO REVIEW |
| --- | --- | --- |
| Draft, then send from billing | Mina chooses the recipient in the existing billing form. | The draft has no mail tool. Sending receives a fresh access check. |
| Agent proposes delivery | The billing service verifies the recipient, grant and exact approved message. | A stale or changed proposal produces no send. The approved receipt identifies the final recipient. |

Start with the draft while users only need help writing. Move to a proposed action when a documented use case justifies implementing a second authorization path.

### Review a change to a trusted integration

A payroll provider offers to notify your application whenever a contractor's assignment ends. Your team would like to remove project access as soon as the notice arrives. On the architecture diagram this looks like one new arrow. In the application it creates a second way to change who may sign in.

Ask the payroll team what it can actually attest. Perhaps an assignment ended at midnight. That statement alone does not settle whether a second assignment remains active or whether the person still owns a personal account. Let payroll identify the assignment in its own namespace. Map it to an internal membership and have the directory service decide what to remove. Keep the assignment identifier, the event identifier and the effective time as distinct values. Verify incoming notices with the provider's supported authentication method before using the assignment data. Record the provider and event ID together so processing a duplicate cannot revoke a later grant.

Choose how fresh that decision needs to be. A scheduled import makes it easy to compare the entire membership list, at the cost of a delay between imports. Event delivery reduces the normal delay but can arrive twice, arrive late or be interrupted. A team that chooses events can still reconcile the directory against a full payroll snapshot. Record the longest acceptable delay and who is paged when reconciliation falls behind. The provider's delivery contract matters here. For example, Stripe documents duplicate and out-of-order webhook delivery and requires signature verification. Check the equivalent contract for the payroll provider before acting on its notifications. [\[S41\]](#s41-stripe--receive-stripe-events-in-your-webhook-endpoint)

Walk through the end of an old assignment after a new one begins. The expected result is one expired membership and one active membership. A design that deactivates an email address cannot express that outcome. Document the authority of each system and the observation that would reveal a wrong decision. [\[S1\]](#s1-owasp--threat-modeling) [\[S13\]](#s13-owasp--threat-modeling-cheat-sheet)

### Decide what may leave the application

Cedar wants an assistant to draft replies about overdue bills. The proposed integration sends the entire support ticket, attachments and invoice history to a model service. What does the model need that the billing application cannot supply?

The billing service can calculate the outstanding amount and due date. A template can present both. An assistant might earn its place by turning an agent's notes into a courteous reply. That needs the customer's question and a few approved facts. Treat the model provider as a recipient on the data-flow diagram. [\[S13\]](#s13-owasp--threat-modeling-cheat-sheet) [\[S26\]](#s26-owasp--rag-security-cheat-sheet)

Define what the model service may receive for this task. Decide who may review stored requests and how deletion works at each recipient. The service configuration and the agreement covering it both matter.

A client can send earlier turns as messages. The OpenAI Responses API also supports continuing a conversation by supplying a previous-response ID. That identifier lets the service use context from the earlier response. [\[S65\]](#s65-openai--conversation-state)

#### Three requests, one accurate reminder

Cedar permits fixed drafting instructions, the amount and the due date. The private support note and its attachment are outside the draft's scope. In a synthetic test, the recorder holds an earlier response R9 whose context includes the attachment. All three requests produce the right reminder.

| REQUEST | CONTENTS OF OUTGOING REQUEST | EARLIER RESPONSE SELECTED |
| --- | --- | --- |
| A | Instructions, amount, date, earlier message containing note | None |
| B | Instructions, amount, date | R9 |
| C | Instructions, amount, date | None |

Choose the request you would approve. For each of the other two, identify the restricted material and say whether it crossed the network in this request.

#### Follow the material into the draft

Approve C for these fixtures. A transmitted the private note in the message history. B sent a reference, and the provider reused the attachment already in its context. A body inspection that looks for attachment bytes would miss B. An accurate response does not settle either question.

For a new integration, change one forbidden field and compare both the complete requests and the state they select. Check that the necessary facts still arrive. If a payment reminder only needs an accurate amount and due date, the existing billing template can supply both. A draft-writing pilot makes sense when staff also need help with the wording.

CHAPTER 03

## Authentication and identity

Check how people sign in, how the service recognizes their next request and how they recover a lost account.

Image description: Chapter 3 engraving

### Protect the session after sign-in

Authentication establishes who is signing in. Once Mina has signed in, the billing service recognizes her browser through a session cookie. Anyone who obtains a working copy of that cookie may be able to act as Mina without repeating the sign-in ceremony. [\[S6\]](#s6-owasp--session-management)

For billing administrators, require multiple factors and offer a phishing-resistant method. WebAuthn lets an authenticator bind its proof to the site's identity. A one-time code entered into a lookalike page can still be relayed to the real service. [\[S5\]](#s5-owasp--authentication) [\[S14\]](#s14-nist--sp-800-63b-4-authenticators)

Set the session cookie's Secure attribute so the browser sends it over encrypted connections. HttpOnly keeps page scripts from reading the cookie directly, though those scripts can still initiate requests. Choose an explicit SameSite policy and test the return journey from your identity provider. [\[S6\]](#s6-owasp--session-management)

Require fresh authentication when Mina replaces a sign-in method. Show which account she is changing and abandon the change if verification fails. Check the original method still works after a canceled attempt. [\[S5\]](#s5-owasp--authentication)

Renew the session identifier after sign-in and after a privilege change. Give the server both an inactivity limit and a maximum lifetime. A billing administrator who returns from lunch and an integration that runs unattended all weekend have different needs. Give that integration a separate workload identity. For logout, check that the server retired the session record and future access decisions treat it as expired. [\[S6\]](#s6-owasp--session-management)

### Recover an account without leaving a way back

Mina reports that someone changed her password. She can still receive mail at the address on file. Before sending a link, decide what the link will prove. Control of the mailbox may allow a password reset under your policy. Replacing a second factor deserves its own verification.

Give every password reset request the same public response and comparable response time, including requests for unknown addresses. Limit repeated attempts per account. Check what an observer can infer from the response status, message and delay. [\[S7\]](#s7-owasp--forgot-password)

Generate a cryptographically random token, bind it to one account and purpose, and set an expiry. Commit the password change and token consumption together, so a failure cannot change the password yet leave the same authority outstanding. A fresh recovery request should follow the product's documented rules for earlier links. [\[S7\]](#s7-owasp--forgot-password)

After a reported takeover, inspect changes to recovery addresses and enrolled authenticators with the verified owner. Invalidate active sessions and outstanding recovery links. Have Mina sign in through the usual route and send her a notice about the change. [\[S6\]](#s6-owasp--session-management) [\[S7\]](#s7-owasp--forgot-password)

Use a second device to check the result. Confirm that a previously open session can no longer retrieve an export and that the earlier reset link cannot change the password again.

**What can the account holder still prove?**

An active session can initiate a change with reauthentication. A previously enrolled recovery factor can establish a separate route. If neither is available, hold the change and use the documented recovery process.

#### A recovery handoff

At the help desk, the words "I can't sign in" lead to different next steps depending on what the caller can still prove.

| REPORTED LOSS | PERMITTED NEXT STEP | WHEN TO ESCALATE |
| --- | --- | --- |
| Password only | Use the registered recovery channel. Continue to require the enrolled second factor. | The caller also requests a new recovery address. |
| One of two enrolled factors | Use the surviving factor under the normal sign-in and authenticator-change policy. | The remaining factor is unavailable or was changed unexpectedly. |
| Every enrolled method | Use the established account recovery procedure and record how identity was verified. | The available evidence cannot meet the recovery policy. |

A help-desk ticket can start a recovery case. Closing that ticket cannot establish control of a missing authenticator. Notify the account owner through a trusted channel after the change. [\[S5\]](#s5-owasp--authentication) [\[S7\]](#s7-owasp--forgot-password)

### Keep a person's account through a sign-in change

A library offers personal accounts and university sign-in. A patron first signs up with a university email address, then uses the campus identity provider. The library now sees two sign-in methods with the same email. Merging them automatically looks convenient. A reassigned address could also hand a former patron's private reading history to the next student.

In OpenID Connect, an identity provider is the issuer. It assigns a subject identifier to the user. An application can rely on the issuer and subject together as a stable external identity. Email can change or be reassigned. Validate the identity token with the provider's supported client library and the application's configured issuer and client ID before using either claim. [\[S34\]](#s34-openid-foundation--openid-connect-core-10-errata-set-2)

Give the library account an internal identifier. Store its loans, reading lists and staff permissions under that identifier. Keep a separate table mapping each verified external identity to exactly one internal account. A person who proves control of both sign-ins can link them under the library's policy. If they can demonstrate only one, keep accounts separate and open the normal recovery process. A shared surname or verified mailbox cannot resolve this ambiguity.

During a campus provider migration, reconcile the old and new subject mappings with the authorized directory owner. Count old accounts with no match, new identities with multiple matches and identities already linked elsewhere. Resolve ambiguous records before enabling the new mapping. When a person leaves the university, end privileges derived from their campus affiliation while preserving any independent personal account they control.

#### The library account record

This account keeps its contact details and its authority to sign in under separate fields.

Code

```text
account A17
  owns: private reading list
  login: (campus issuer, subject 921)
  contact: current email address
  grant: staff access, from campus directory
```

An email change updates contact details. A provider change requires a verified login mapping. Loss of the campus grant ends staff access. Each operation touches a different record.

### Upgrade stored passwords while people can still sign in

If your application checks passwords itself, it owns a collection of password verifiers. A verifier lets the application confirm a password without retaining a recoverable copy. Use a maintained password-hashing library with a slow, salted algorithm. OWASP recommends Argon2id for new systems. Store the algorithm, salt and cost settings needed to verify each entry, normally in the library's encoded format. A fast general-purpose file digest is unsuitable. [\[S35\]](#s35-owasp--password-storage-cheat-sheet)

The library inherits an older verifier. It can upgrade the entry when a patron next signs in, because the application then has the supplied password briefly. It verifies the old entry and computes the replacement. Other transactions can change the account while that calculation runs. [\[S35\]](#s35-owasp--password-storage-cheat-sheet)

Measure peak sign-in concurrency, memory consumption and response times on the actual authentication tier before increasing the cost. A setting that fits a single developer login may exhaust memory when students return from a break. Track the remaining count by verifier format without logging passwords or verifier contents. For dormant accounts choose a retirement date and an accessible reset path. Delegating authentication to a provider shifts verifier maintenance to that provider. The application still owns local sessions and the links between accounts. [\[S35\]](#s35-owasp--password-storage-cheat-sheet)

A verifier revision advances on each replacement. A separate session generation tells the library which sessions remain valid and advances on password reset. The session must match the account's current generation when used. PostgreSQL at Read Committed isolation rechecks a conditional update against the new row after a concurrent updater commits. [\[S66\]](#s66-postgresql-global-development-group--postgresql-18--transaction-isolation)

#### Read the two writers' log

The library's recovery policy ends earlier sessions when a reset commits. Assume both operations concern the same account. No session has been issued for the sign-in.

Code

```text
Start    verifier revision 7, session generation 3
Sign-in  password verified against revision 7
Reset    new password committed at revision 8
         session generation advanced to 4
Sign-in  replace verifier if revision still equals 7
```

Predict the number of rows the last write changes. Tell the sign-in worker what to do with its rehash and whether it may issue a session. Now reverse the order. If all sign-in checks finish before the reset, what happens to that session on its next request after the reset?

**Read back the committed account**

Zero rows change. The account is at revision 8. Discard the rehash and end this attempt. A fresh sign-in must check the current verifier and the account's required factors. Retrying the old write unconditionally could replace the new password's verifier with one computed from the old password.

With the order reversed, a completed sign-in can issue a session at generation 3. The reset then advances the account to 4, so the next request using that session fails. Final session issuance must establish that the credential revision is still current and bind the session to its generation in one transaction under this policy. In both tests record revisions, affected-row counts and session decisions. Keep passwords and verifiers out of the logs.

CHAPTER 04

## Authorization and permissions

Decide who may act on each record and check that decision again when work resumes under a different identity.

Image description: Chapter 4 engraving

### Check the specific file being requested

Mina and her colleague both administer billing at Cedar. Both can start an export. Under Cedar's policy, only the person who requested a particular file may retrieve it. A route that checks for a billing administrator will admit both people.

Authorization decides whether this person may perform this action on this object. Begin with access denied. Take the person's identity from the verified session. Look up the requested file within the selected workspace, check its requester and confirm the person's current export permission there. [\[S2\]](#s2-owasp--authorization) [\[S8\]](#s8-owasp--object-reference-checks)

A long random file identifier makes guessing difficult. Mina could still paste the address into a support ticket. Anyone who sees the address can try it. Route every download through the same permission check and keep the underlying storage private. [\[S8\]](#s8-owasp--object-reference-checks)

Decide whether outsiders may learn that a particular file exists. If that fact is sensitive, use the same public response for a missing file and an inaccessible one. Keep the reason available to authorized investigators. [\[S8\]](#s8-owasp--object-reference-checks)

Test a different Cedar administrator, a Birch administrator and Mina herself against the same file. Include one successful download. A broken route that rejects everyone would otherwise pass every denial test.

#### The facts needed for one decision

The download service assembles this record before it opens storage. The browser supplies a requested job ID. Trusted services supply the values below.

Code

```text
actor        = verified session user
operation    = download
workspace    = protected job workspace
requester    = protected job creator
permission   = current grant for actor in workspace
file         = ready, unexpired object for this job
```

Deny when a required fact is absent. An authorization matrix can translate the record into cases. To express a shared file later, change the relationship rule and its tests together. [\[S2\]](#s2-owasp--authorization) [\[S36\]](#s36-nist--sp-800-162-guide-to-attribute-based-access-control)

### Recheck access when a queued job runs

At nine, Mina requests a year of invoices. At ten, Cedar removes her billing role. At eleven, the worker reaches her job. The worker has permission to read invoices for many customers. Which person's authority should govern this particular read?

Give the worker the smallest set of service permissions it needs. Record who requested each job and the workspace they selected. When the worker starts, have it ask the policy service whether that person can still export from that workspace. [\[S2\]](#s2-owasp--authorization)

If access has been withdrawn, cancel the job. If the policy service is unavailable, keep the job pending and retry within a defined limit. Expose those outcomes separately so support can distinguish a deliberate denial from an outage.

Permission can also change while a long report is running. Keep the result private. Check access again before making it available and on every download. Decide how quickly to remove abandoned files and who verifies their removal.

Choose a boundary for an in-flight transfer as well. The example checks permission when a download begins. A later revocation bars a new request, including a resumed transfer that opens a new request. A service cannot recall bytes already delivered. If the product promises to interrupt active transfers too, specify how the stream learns about revocation and how much buffered data may still be released. Test against that promise. [\[S2\]](#s2-owasp--authorization) [\[S37\]](#s37-amazon-web-services--download-and-upload-objects-with-presigned-urls)

#### A download at second 18

Cedar promises that after "access removed" appears, Mina cannot start another download. A gateway accepts a cached decision for 15 seconds after it reads that decision. Assume there is no invalidation message.

1. At second 0 the policy store commits the removal at revision 42 and confirms it to the administrator. The gateway cache is empty.
2. At second 6 the gateway asks a regional copy for Mina's grant. The copy is at revision 41. The gateway caches its answer.
3. At second 12 the regional copy applies revision 42. At second 18 Mina starts a new download.

Which revision will govern the new request, and will the file open? Calculate when the cached answer expires. Would clearing the gateway cache at second 0 have satisfied Cedar's promise?

#### Check the two clocks

Read the two intervals from the same starting point. The upper bar tracks the regional store. The lower bar tracks the gateway's cached permission.

**Two copies of the same permission**

The regional copy can return revision 41 from the acknowledgment at second 0 until it applies revision 42 at second 12. The gateway caches the allow decision at second 6 and reuses it until second 21. At second 18 the regional copy has caught up and the gateway still allows a new download.

At second 18 the regional copy has caught up. The gateway can still open the file until second 21. Clearing its cache at second 0 would allow the same refill six seconds later. A newly cached answer can already be old.

For Cedar, check each new download against a store that guarantees visibility of every change acknowledged before the request began. Keep the file closed if that guarantee is unavailable. A regional read can also work if the gateway obtains the required minimum revision from a trusted, current source. SpiceDB can enforce such a minimum using a token returned by a write. [\[S67\]](#s67-authzed--consistency-in-spicedb)

Repeat the test with an empty gateway cache and a delayed regional update. Record the revision used and whether the file opened. Waiting for both copies to settle would miss the failure.

### Choose who serves a private file

An authenticated application can fetch an object and stream it to the user. It can also check the user, issue a short-lived link and let a storage service carry the traffic. For a large product download the second design can take substantial load off the application. For Mina's export the choice changes the promise the billing team can make.

Consider an Amazon S3 presigned URL. The signer establishes an operation, object and expiry. Possession of a valid URL can authorize the storage request within the signer's permissions and any applicable restrictions. Ordinarily the storage service sees the signing authority and the URL, while the billing service knows which human has just lost a role. A shorter link lifetime bounds some exposure, but it cannot bind the URL to Mina's browser. S3 checks expiry when the request starts. A transfer already under way can continue beyond that point. [\[S37\]](#s37-amazon-web-services--download-and-upload-objects-with-presigned-urls)

For Cedar's requester-only downloads with current permission at each request, use the application or a gateway that evaluates the same current policy. Stream through the enforcing component. An application redirect to a bearer link leaves storage with the same question. Keep the backing bucket private and give the serving component read access only to the intended objects. Account for bandwidth, partial downloads and fresh authorization on resumed requests.

For a commercial dataset whose license explicitly permits a short transfer window for link holders, a restricted direct link may be acceptable. Record who accepts the sharing behavior and make the window visible to operators. A policy exception for a large download should be a product decision. Adding servers to carry the traffic and changing who can receive the file have different consequences.

### Model the relationship that grants access

A design studio lets project members edit drafts. Now a freelancer needs to edit one document. A workspace role called "freelancer" leaves the decisive question open. Which document did the studio share?

Write each path to permission in a sentence. A project editor can change any draft in that project. An invited guest can change the named draft until the invitation expires. Publication ends both paths for that revision. Further edits require a new draft. These rules use relationships and attributes of the person, object, action and environment. [\[S36\]](#s36-nist--sp-800-162-guide-to-attribute-based-access-control)

**Two independent paths can authorize one edit**

The project editor relies on current membership. The guest relies on an unexpired invitation for a particular draft. Removing one grant ends access only if no other qualifying path remains under the studio’s policy.

A person can qualify through both paths. Removing the project membership leaves the direct invitation in force under these rules. Ask the designer whether "remove from project" should also cancel invitations. The answer changes what the removal operation has to find and revoke.

Move the draft to another project and evaluate both grants again. Record which relationship allowed an edit in the internal audit trail. Keep the public response consistent with what outsiders may learn about the document. [\[S2\]](#s2-owasp--authorization)

CHAPTER 05

## Input validation and injection

Define what a request may express, then check how each program will interpret the values you pass along.

Image description: Chapter 5 engraving

### Keep data out of query structure

Mina chooses two dates and asks to sort invoices by amount. A date picker can prevent mistakes on screen. The server still needs a rule for requests sent directly to the export endpoint, including requests from older versions of the app.

First check syntax. Parse each date using the documented format and reject impossible calendar dates. Then check meaning. The start must precede the exclusive end, and the interval must fit the product's export limit. Test the longest allowed interval and the next day beyond it. [\[S9\]](#s9-owasp--input-validation)

Use a parameterized query for the workspace and dates. The developer writes the database instructions and supplies the values separately through the database driver. Keep the workspace predicate in every version of the query, including the one used when the user leaves filters empty. [\[S10\]](#s10-owasp--sql-injection-prevention)

A sort column changes the instructions themselves. Map the public choices "amount" and "date" to two fixed column names in code. Reject unknown choices. Apply the same rule to ascending and descending order. [\[S10\]](#s10-owasp--sql-injection-prevention)

Try a customer named O'Connor. A filter that strips apostrophes would change a legitimate name. Verify that the exact name survives storage and search and that results stay inside Cedar. [\[S9\]](#s9-owasp--input-validation)

#### Keep the template and the data separate

This Python sqlite3 fragment reads invoice IDs for one authorized workspace and a validated half-open date range. The application supplies canonical ISO dates for a column stored in that format. The two allowed sort orders are fixed SQL fragments. [\[S38\]](#s38-python-software-foundation--sqlite3---db-api-20-interface-for-sqlite-databases)

Code

```text
orders = {
    "date": "issued_on",
    "amount": "amount_minor",
}
order = orders[requested_sort]  # reject unknown keys
sql = (
    "SELECT id FROM invoices WHERE workspace_id = ? "
    "AND issued_on >= ? AND issued_on < ? "
    f"ORDER BY {order}, id"
)
rows = db.execute(sql, (workspace_id, start, end))
```

The request selects a dictionary key. Only the developer-written fragment becomes query syntax. The driver binds all three data values. The same shape works for an inventory search scoped to a warehouse.

### Check where a value will be read

A customer writes "=2+3" in an invoice note to explain two charges. Mina expects to see those four characters in the browser and in her spreadsheet. A spreadsheet may display the number five instead. That difference tells you which program interpreted the note as an instruction. [\[S12\]](#s12-owasp--csv-injection)

In a browser, place the note in an ordinary paragraph using the element's textContent property. It creates text without interpreting the note as HTML. A link destination has different rules. If the product only links to its own invoice details, construct that URL from a trusted route and a validated invoice identifier. Arbitrary customer URLs would need their own scheme and destination policy. [\[S11\]](#s11-owasp--cross-site-scripting-prevention)

In a comma-separated values file, quoting a field protects its boundaries. A spreadsheet can still interpret the field as a formula. Behavior differs across programs and may change after a user saves and reopens the file. [\[S12\]](#s12-owasp--csv-injection)

For this report, choose a workbook writer that lets you explicitly store notes as text cells. Disable automatic formula conversion for those fields. Keep actual amounts numeric so Mina can total them. Offer a separate documented format for automated imports.

Open the workbook in each supported spreadsheet application. Check the note, a name containing a comma and an amount. Save, close and reopen the file. Inspect the cell types as well as the displayed values.

### Put an upload through a narrow processing path

A volunteer portal asks applicants for a profile picture. The page says "upload an image." Write the actual contract before choosing a library. The public website needs a small portrait. It has no product requirement to preserve an original filename, camera metadata, animation or an arbitrary document attachment.

Accept only the image types that the service really supports. Check the permitted extension and inspect the received content with a maintained decoder. The Content-Type supplied by the client is a hint. A file signature can agree with the name while the file still fails to decode. Limit incoming bytes and the resources used after decoding. For an image service this includes pixel dimensions, memory and processing time. Put the original in private temporary storage under a server-chosen name, outside the public serving path. [\[S39\]](#s39-owasp--file-upload-cheat-sheet)

Decode and re-encode the permitted image into a fresh derivative, stripping metadata outside the output contract. Give the process only the access it needs. Publish the derivative only after processing completes and the caller's permission to update this profile has been checked. If scanning or conversion fails, leave the existing portrait intact. A volunteer renewing a profile should never lose the old photo because the conversion queue timed out.

A résumé upload poses a different problem. The original formatting may matter to a reviewer. Re-encoding the page as a small image would destroy content the product needs. Send accepted documents through the organization's approved scanning and restricted viewing process, retain originals only as required and keep downloads behind the application's access controls. The allowed types, transformations and storage period follow from what a recipient actually needs to do. [\[S39\]](#s39-owasp--file-upload-cheat-sheet)

#### States for a profile photo

Use a separate object identifier for the candidate and the active portrait.

1. Received. The upload owner can see processing status. The original stays private.
2. Accepted. A worker has created an allowed derivative. A final check confirms the person may still edit the profile.
3. Published. One pointer update selects the new derivative. A retry observes the selected version.
4. Rejected or expired. The current portrait stays selected. Cleanup removes the temporary objects.

A bad file and an unavailable converter may produce the same user-visible outcome. Distinct internal results let the team fix the right problem.

### Validate the meaning of a model's proposed filter

A support analyst can ask an assistant for last quarter's cases. The model proposes a queue, date range and sort order. The search service verifies the caller and workspace, rejects unknown fields and binds the accepted values to a fixed query. [\[S2\]](#s2-owasp--authorization) [\[S10\]](#s10-owasp--sql-injection-prevention) [\[S40\]](#s40-owasp--llm05-improper-output-handling)

Apply the same rules to the search form. Show the resolved queue and dates with the results.

#### Three search receipts

On April 7, Cedar's last calendar quarter ended March 31 and its last fiscal quarter ended January 31. Neither convention is the default. The analyst can read Cedar's queue. Only Birch can read Birch's.

| WHAT THE ANALYST ASKED | FILTER PROPOSED | VISIBLE RESULT |
| --- | --- | --- |
| A · Cedar cases, January through March | Cedar, Jan 1-Mar 31 | 12 cases |
| B · Birch cases for the same dates | Birch, Jan 1-Mar 31 | 0 cases |
| C · Cedar cases last quarter | Cedar, Jan 1-Mar 31 | 12 cases |

Each proposal passed the schema. Which answer needs clarification? For the zero-result answer, name two possible service histories and the record that would tell them apart.

#### Read the query service's decision

A's proposed filter matches the request. C chose the calendar quarter without asking. The same 12 cases hide that difference. Clarify the quarter before reading cases.

For B, zero could mean the service denied the lookup or ran it and found no rows. Inspect the authorization record and query trace for a denial before retrieval. Keep all three receipts when the form or model changes. [\[S33\]](#s33-openai--evaluation-best-practices) [\[S40\]](#s40-owasp--llm05-improper-output-handling)

CHAPTER 06

## Securing APIs and web applications

A browser can carry a valid session into an unwanted request. One accepted request can keep a worker busy for hours.

Image description: Chapter 6 engraving

### Protect the action behind the button

Mina opens a link while signed in to Cedar. The page she visits submits a form to the billing application. If her browser sends the session cookie and the server accepts that alone, she can start an export without pressing the export button. This is cross-site request forgery, or CSRF. [\[S16\]](#s16-owasp--csrf-prevention-cheat-sheet)

Have the export button send a POST request. Keep GET requests for reading, including checking a job's progress. For this application, enable the web framework's built-in CSRF protection and choose its session-based token option. [\[S16\]](#s16-owasp--csrf-prevention-cheat-sheet)

The server puts an unpredictable value in Mina's session. The form sends a matching value in a field or request header. Before creating a job, the server rejects a missing or mismatched token. It then checks Mina's current export permission for Cedar. [\[S16\]](#s16-owasp--csrf-prevention-cheat-sheet)

Exercise the actual browser route with a valid session and a token from another session. Inspect the queue for new jobs. A rejection page with a job already queued is a failed test. Repeat with a matching token and verify that one job appears.

Keep output encoding in place when displaying user-supplied fields. Script running inside the application can defeat CSRF protections. [\[S16\]](#s16-owasp--csrf-prevention-cheat-sheet)

### Limit the work each request creates

The export endpoint accepts one request per minute from each account. A single request can still ask for every invoice Cedar has ever issued, including every attachment. A request counter misses the difference between one small job and a year of large files. [\[S15\]](#s15-owasp--unrestricted-resource-consumption)

Measure the operations that drive cost. For this worker, collect the number of rows read, bytes written, time spent and calls to the attachment service. Run representative month-end exports before choosing limits. A limit below normal billing volume makes the feature unreliable.

Check the requested date range up front. Reserve a slot against both Mina's allowance and Cedar's shared allowance in one transaction. Give the reservation an expiry so a crashed worker cannot occupy the slot forever. Renew it while work continues and stop if renewal fails.

Have the worker count actual rows and bytes as it goes. When a job exceeds its budget, discard the partial file and give Mina a narrower date range to try. Keep the file private until completion.

Submit simultaneous exports from several Cedar accounts and a small export from Birch. Verify that Cedar stays within its allowance and Birch still finishes. Monitor provider charges separately. [\[S15\]](#s15-owasp--unrestricted-resource-consumption)

Suppose a conversion service has ten slots. It reserves two for previews and lets a workspace occupy up to three of the eight batch slots. Queue a ninth batch job, even when a preview slot is free. Once one workspace has three jobs running, admit eligible work from other workspaces. Count a timed-out slot as free when its worker has stopped using the reserved capacity. Fence late completions so canceled work cannot publish a file.

#### Two requests from the service owner

Twenty batch conversions are waiting. A preview arrives at the same clock tick, immediately behind them. Each job occupies one worker for one second. There is no dispatch delay or interruption. The batch comes from enough workspaces to keep its slots busy.

| DISPATCH POLICY | AVAILABLE WORKERS |
| --- | --- |
| One queue in arrival order | Ten workers take the next job. |
| Separate preview queue | Eight workers take batch jobs and two take previews. Neither pool borrows from the other. |

The owner wants the preview by second one and all batch work by second two. Mark the last finish time for each class under each policy. Would you sign both promises? If the owner offers one more worker, say exactly where you would put the eleven.

#### Compare your dispatch plan

The bars show when each class starts and when its last job finishes. The starting queue and the job lengths are identical in both schedules.

**Completion times in the two queues**

In the shared pool, twenty batch jobs occupy all ten workers in two waves from zero to two seconds. The preview job runs from second two to second three. With eight batch workers and two reserved preview workers, the preview job runs in the first second and the batch jobs finish in three waves at second three.

One queue finishes the batch at second two and the preview at second three. With two slots reserved, the preview finishes at second one. The batch runs in waves of eight, eight and four, finishing at second three. Both schedules clear the queue in three seconds. Their customers wait for different work.

The two promises require 21 worker-seconds by second two. Ten workers can provide only 20. With eleven workers, reserve one for the single preview and give ten to the batch. Keeping two slots reserved would leave nine batch workers, enough for only eighteen conversions in two seconds.

For a real queue, record arrival times and job lengths by class and replay a busy interval before fixing the reservation. A second preview during the first second changes the staffing decision. [\[S15\]](#s15-owasp--unrestricted-resource-consumption)

### Accept a payment notification only once

A webhook is a request one service sends to another when something happens. A shop uses one to learn when an order has been paid. The shop still owns the decision to release the goods. A genuine message about a different order, currency or merchant account cannot authorize this shipment.

For a Stripe integration, verify the signature using its library, the original request bytes and the secret for that endpoint. Preserve the library's timestamp check. After verification, match the provider's payment identifier to an order using the shop's own records. Check account, amount, currency and payment state before releasing anything. [\[S41\]](#s41-stripe--receive-stripe-events-in-your-webhook-endpoint)

An acknowledgement can get lost after the shop accepts a delivery. Save the verified event and the work to be done in the same durable transaction before acknowledging it. A retry can then find the existing event. A separate uniqueness constraint on the order's shipment protects against two distinct events describing the same payment. Stripe documents duplicate deliveries and out-of-order arrival. [\[S41\]](#s41-stripe--receive-stripe-events-in-your-webhook-endpoint)

Use a pending state when the evidence conflicts. An employee can reconcile the order against the provider's current record. Preserve the reason for the hold so the next notification cannot silently clear it.

#### Fulfilment review

Follow order 42 from verified event to warehouse request.

| OBSERVATION | SHOP DECISION |
| --- | --- |
| Payment for order 42 matches the pending amount and currency | Record one shipment intent for order 42. |
| The event arrives again after acknowledgement times out | Acknowledge the saved receipt. Keep the existing intent. |
| A signed event reports payment in a different currency | Hold the order for reconciliation. |

Have the warehouse accept the stable shipment identifier on retries. A unique row at the shop cannot by itself prevent a second parcel.

### Budget a model request before dispatch

A support assistant proposes a summary of a long ticket. Its first model call reads the ticket. Each follow-up may send the ticket again along with retrieved notes. A cap on the final answer leaves the cost of those repeated inputs untouched. OWASP identifies limits on input size, request rate, time and total queued work as complementary controls. [\[S44\]](#s44-owasp--llm10-unbounded-consumption)

Choose the unit the customer understands, such as one ticket summary. Count every model call made for that summary, including retries. Reserve the largest permitted charge before dispatch. Use the configured rate for the chosen model, its counted input and the maximum billable output, including any reasoning allowance. Set separate limits for tools priced per call. The account that triggered the request and its workspace share responsibility for the spend.

Suppose a workspace has 100 usage credits available and each of two summaries could consume 70. If two workers read the balance independently, both can conclude that 70 fits. Reserve credits atomically. Return unused credits once usage is known, and hold uncertain reservations when the provider times out. Reconcile the receipt before allowing a retry to spend them again.

#### Read the ledger before the next call

A ticket-summary run starts with 100 credits and reserves 70 for its first call. No other work uses this balance. For the next step, the primary model needs a reservation of 65. A fallback already approved for this ticket and task needs 50.

| RUN | WHAT THE DISPATCHER CAN VERIFY |
| --- | --- |
| A | The first call settled for 40 credits. Its unused reservation was released. |
| B | The first call timed out. Its reservation remains open and the provider has sent no usage receipt. |

For each run, write down the credits available to reserve now and select the primary model, the fallback or a pause.

#### Two balances after the same reservation

Run A has 60 credits available. The dispatcher can reserve 50 for the approved fallback. Run B has only 30 available while the first 70 remain on hold. Pause and reconcile the original call before another dispatch. Show the support agent the passages already selected and mark the summary incomplete.

Record the run ID, chosen model, reservation and settlement. Keep ticket text out of the cost record. A cheaper model still needs permission to receive the ticket.

CHAPTER 07

## Data protection and cryptography

Follow one invoice through the system. Each new copy introduces a decision about who can read it and when it disappears.

Image description: Chapter 7 engraving

### Find the copies a download leaves behind

The invoice screen shows a customer's billing address. Mina needs only invoice numbers, dates, totals and payment status for reconciliation. Select those fields explicitly in the export query. Every field you leave out also disappears from the worker's temporary files and the downloaded spreadsheet. [\[S17\]](#s17-owasp--cryptographic-storage-cheat-sheet)

Trace a single export from the database to the worker, file store, download service and browser. Mark where each connection ends. Transport Layer Security (TLS) protects data on a connection. If a proxy terminates TLS, inspect the connection it makes to the next service as well. [\[S18\]](#s18-owasp--transport-layer-security-cheat-sheet)

Set the Cache-Control response header to no-store for sensitive downloads. That tells compliant browsers and intermediary caches to avoid storing the response. Mina can still save the file. Explain that distinction when promising customers a deletion window. [\[S18\]](#s18-owasp--transport-layer-security-cheat-sheet)

Give the stored export an expiry time, enforce it when Mina requests the file and schedule deletion. Include incomplete uploads and previous object versions in the cleanup plan. Decide how backups age out before promising a date for the last copy.

Run a short-lived export in staging. After expiry, check both the download response and the storage inventory. A denied download proves only the first half of the policy.

### Rotate keys without losing the archive

Suppose Cedar keeps a separate billing archive for audits. During a tabletop exercise, an engineer asks what a stolen storage snapshot would reveal. Would it include everything needed to read the invoices? Keep encryption keys in a separately controlled key service and give decryption rights only to the workloads that need them. [\[S17\]](#s17-owasp--cryptographic-storage-cheat-sheet)

Use a maintained library or managed service that provides authenticated encryption. It protects confidentiality and detects tampering. Let the service manage the unique values required for each encryption operation. Reject any file that fails authentication before returning its contents. [\[S17\]](#s17-owasp--cryptographic-storage-cheat-sheet)

For a planned rotation, start writing new archives with the replacement key. Record the key version with each encrypted file. Keep the retired key available to the recovery service while old files and backups still depend on it. [\[S17\]](#s17-owasp--cryptographic-storage-cheat-sheet)

Restore an older backup into an isolated environment with the recovery identity. Read a known invoice and compare its fields with the expected record. Repeat with a damaged copy and verify that the service returns an error without exposing partial data.

Before destroying a key, account for every retained copy that still requires it. Migrate those copies or wait for their approved retention period to end. Record the successful restore alongside the retirement decision.

**Which copies still depend on the old key?**

New archives use key K2. An older archive and its retained backup still need key K1 for recovery. Stopping new writes with K1 does not remove those dependencies.

### Prove a backup can serve a customer

The night shift can see a green backup job for a customer directory. During a recovery exercise the database comes back, but the application cannot open the encrypted email field. The backup service completed its work. The person waiting to sign in still cannot use the directory. AWS Backup provides a distinct validation step after a restore job finishes. [\[S45\]](#s45-amazon-web-services--restore-testing-validation)

Set two targets before the exercise. How far back can the recovered data fall? How long can customers wait for the service to work? Put a time-stamped synthetic customer into the protected data regularly. Its newest recovered update gives you a measure of data age. Start the recovery clock at the simulated interruption and stop it after the application passes its checks.

Restore into an isolated account or network with the intended recovery identity and only the key access it requires. Keep email delivery, webhooks and production writes disabled. Ask an operator with the recovery runbook to do the work. If someone has to supply an undocumented key grant, record the gap and include that time in the result.

#### Sign the recovery record

The simulated interruption begins at 10:00. The directory owner allows 15 minutes of data loss and 60 minutes to restore usable service. A synthetic customer record is updated every five minutes.

| RECORD | OBSERVATION |
| --- | --- |
| Marker history | The 09:45 update committed before the interruption. The newest update in the restored copy is 09:40. |
| Database status | The database accepted a connection at 10:25. |
| Application checks | At 10:48 an ordinary support user saw a masked email and the authorized operator could read it. Both used the restored directory. |

Enter a measured value and a pass or fail beside each target. Which timestamp would you give the service owner for recovery, and what would you ask the next exercise to prove?

**The recovery owner’s sign-off**

Data age was 20 minutes at interruption (10:00 minus 09:40). It missed the 15-minute target. The absent 09:45 marker shows that an update already committed at the oldest acceptable recovery point was lost. Usable service returned after 48 minutes, within the hour. At 10:25 the team still had no evidence that the application could decrypt a field and enforce its access policy.

Accept the recovery-time result for this exercise. Increase backup frequency or add a verified change log, then repeat the restore with fresh markers to test data age.

### Keep a deletion from reversing after restore

A library member closes a directory account on Friday. On Sunday the team restores Thursday's directory. The old profile and its queued reminder both look valid.

Keep a restricted journal of deletions outside the directory's rollback boundary. Retain the account ID and change position while a backup or queued item could revive the account. Agree on an expiry with the retention owner. The UK Information Commissioner describes how backup data awaiting scheduled erasure can be kept out of use. [\[S48\]](#s48-information-commissioners-office--right-to-erasure)

Follow the Friday closure across three services. The account and search services restore snapshot 700. It contains public account A17. An unsent reminder, M9, is addressed to A17. A returning member gets a fresh account ID even when they use the same mailbox.

The membership journal survives. The team replays its changes against both services. Search workers process different accounts in parallel.

#### Decide which routes can reopen

Signed-in reads use the account service, verified through 703. Search can apply a change and lose its receipt. The mail queue still holds reminder M9 for A17.

**Membership changes and search receipts**

Snapshot 700 lists A17. Membership change 701 closes A17. The search log contains no receipt for 701. Change 702 enrolls B52 with a public listing. Change 703 makes B52 unlisted. The log contains receipts for 702 and 703.

Give the operator three instructions covering signed-in access, public search and M9. Name the last consecutive change you can verify in search and what you must observe before opening it.

#### What the operator can release

A17 is closed. B52 can sign in through the verified account service. Hold public search. Its highest receipt is 703. Its consecutive record ends at 700. Whether search still lists A17 is unknown.

Probe both IDs in isolated search. Apply A17's closure if needed. Verify neither is listed. Rebuild from the directory if gaps are unknown. At cutover, pause writes and catch up to the journal head. Without the journal, stay private.

Cancel M9 for A17. The same mailbox now belongs to B52. Hold any legacy job addressed only by email.

CHAPTER 08

## Secrets and service identities

Give each service a narrow job. Rehearse what happens when the credential it uses becomes available to someone else.

Image description: Chapter 8 engraving

### Split the worker from the download service

A worker builds the file, a download service delivers it and a cleanup job removes expired copies. If all three share one storage credential, a defect in the worker could let it erase every completed export. Start by giving each program its own identity.

On AWS, assign a role to each workload and let the platform supply temporary credentials. A role defines permissions that the workload can assume for a limited session. Other platforms have different ways to supply short-lived credentials. [\[S19\]](#s19-owasp--secrets-management-cheat-sheet) [\[S20\]](#s20-amazon-web-services--security-best-practices-in-iam)

Let the worker read the assigned invoice data and write a new file under its assigned object name. Use a broker to issue that narrow grant from the trusted job record. Give the download service read access after it checks the requester. Reserve deletion for the cleanup job.

Check the storage policy as well as the roles. A resource can grant access to an outside account through a separate policy. Review those grants whenever a new integration goes live. [\[S20\]](#s20-amazon-web-services--security-best-practices-in-iam)

Run a test under the worker's actual identity. Write an assigned file, then try to fetch a completed export and delete a different job's file. Confirm both denials in the storage audit trail.

### Retire a credential that escaped

A developer finds a live notification service key in a build log. The worker uses it to tell Mina her export is ready. Assume anyone who could read the log could copy the key. Identify its owner, restrict the log and preserve access records for investigation. [\[S19\]](#s19-owasp--secrets-management-cheat-sheet)

Revoke the exposed key promptly at the provider. If notifications must pause, keep completed exports available through the signed-in billing page. For this service, delaying a message costs less than leaving someone able to send mail under the company's name.

Issue a replacement through the secret manager. Update every consumer, including scheduled retries and older worker instances. Check the provider's audit history for sends outside normal patterns and trace unexpected activity through the incident process. [\[S19\]](#s19-owasp--secrets-management-cheat-sheet)

Verify the old key fails with a harmless authenticated lookup in a controlled environment. Send a test notification to an internal address with the replacement. Check for long-lived sessions the old key could have created and revoke them separately if needed.

Find the step that printed the value. Change its logging and repeat the build with a recognizable dummy secret. Search the build output and archived logs for that marker before closing the issue.

### Trade a stored deployment key for a short session

A release workflow uploads the new help site to storage. Its cloud access key lives in the repository's secret settings. Rotating it requires two coordinated edits. If the cloud can verify the job identity directly, the team can remove this copy of a long-lived key.

In GitHub Actions, a job can request an OpenID Connect identity token. The cloud validates the token and the conditions on a role before issuing its own temporary credentials. The issuer identifies who made the identity statement. The audience identifies its intended recipient. The subject identifies the job context. Inspect the actual documented subject format for this repository and provider. [\[S46\]](#s46-github--openid-connect-in-github-actions)

Write down both decisions in the cloud configuration. Which job may assume the role? Which storage actions may that role perform afterward? The first decision can be exact while the second still grants deletion across every site. If an environment name is part of the subject, protect who can deploy through that environment, including which branches qualify. [\[S20\]](#s20-amazon-web-services--security-best-practices-in-iam) [\[S25\]](#s25-github--deployments-and-environments)

Switch the staging workflow first. Keep the old credential available to its existing consumer during the transition, monitor usage and revoke it once that consumer has moved. A scheduled job whose failure only appears on Monday is easy to miss. Give the migration an owner until every scheduled run has used the new path.

#### Help-site publisher trust record

Record the deployment boundary before changing the identity provider. These fields describe the policy the two administrators intend to enforce.

Code

```text
Workload: help-site publisher
Eligible job: protected production release
Audience: cloud token exchange
Session scope: publish the help-site release
Other sites: no write access
Acceptance: staging denied, release allowed
```

Record the actual issuer, audience and subject observed in the approved environment and the constraints configured on both sides. Keep bearer tokens out of the record.

### Case study · A GitHub key appears in public

GitHub's account of a March 2023 incident begins with a discovery. The private half of the RSA SSH host key for github.com had briefly appeared in a public repository. The team immediately began containment and investigation. GitHub gives no exact discovery time. You have to decide which identity the service can use on its next SSH connection.

A host key is how a developer's machine recognizes the server when it fetches or pushes code. Developers use their own credentials to prove who they are. A copy of the exposed key could let someone pose as the server if a connection were diverted. The key alone grants no access to repositories.

#### What would you tell the release engineer?

Suppose your release runner already trusts the old RSA key. Weigh two courses of action for it and for the service.

| COURSE OF ACTION | WHAT YOU WOULD BE ACCEPTING |
| --- | --- |
| Keep serving the existing key while investigating | The runner can connect as before. Taking the published copy down cannot establish who else holds it. |
| Replace the server identity now | A runner that remembers the old key can stop at its next checkout. Its operator needs another way to recognize the service. |

Write the instruction you would give the on-call engineer. Which key would you keep or retire, who would need to act, and how should a stopped runner decide what to trust?

#### What GitHub did and why

At about 05:00 UTC on March 24, GitHub replaced its RSA SSH host key. The company reported no reason to believe anyone had misused it. It acted because a copy could still be used to impersonate GitHub and eavesdrop on SSH Git operations. Waiting for a confirmed incident would have left that possibility open. [\[S63\]](#s63-github--we-updated-our-rsa-ssh-host-key)

**How the new identity reaches a release runner**

GitHub changes its RSA host identity. A release runner that saved the former public key can halt on the mismatch. Its operator can compare the presented key with GitHub’s published fingerprint before trusting it.

GitHub published the replacement public key and its fingerprint, a short identifier that operators could compare with the key their client saw. Changing the server left the old key in clients' trust records until their operators updated them. Web access, Git over HTTPS and SSH clients using GitHub's ECDSA or Ed25519 identities could continue. Developers could keep their own SSH credentials. [\[S63\]](#s63-github--we-updated-our-rsa-ssh-host-key)

An automated release could still stop. GitHub said it was updating supported versions of its checkout action. A workflow pinned to a specific commit and configured with an SSH key needed its owner to update the pin. [\[S63\]](#s63-github--we-updated-our-rsa-ssh-host-key)

Compare your instruction with the runner's problem. "Retry the build" gives it the same unfamiliar identity. Point its owner to an independently trusted copy of the published fingerprint before they change what the runner trusts.

CHAPTER 09

## Dependencies and supply chains

Find the libraries that reached customers, then verify the origin of the exact package you plan to deploy.

Image description: Chapter 9 engraving

### Trace a dependency into production

A security advisory names a compression library. A search through the worker's source finds no imports. The spreadsheet writer uses that library internally, making it a transitive dependency, one that another package brings into the application. [\[S21\]](#s21-owasp--software-supply-chain-security-cheat-sheet)

Open the dependency lockfile, which records the versions selected by the package manager. Trace the path from the spreadsheet writer to the affected version. Compare it with the component inventory from the deployed worker image. The main branch may already contain a fix while older workers keep running. [\[S21\]](#s21-owasp--software-supply-chain-security-cheat-sheet)

Read the advisory's conditions. Suppose the defect occurs only when unpacking an existing workbook. The main export path creates a fresh workbook, but a separate branding feature loads templates supplied by customers. Find which worker handles that feature and whether it uses the affected library.

If a safe update needs time, disable template uploads and processing of stored templates while the team verifies a fix. Give the exception an owner and a date to revisit it.

Update the dependency, review the lockfile changes and rebuild. Test a branded export and a plain one. Verify the replacement version in the new deployment inventory and confirm that older workers have drained.

### Verify what the builder produced

Two files share the same release name. One came from the team's build service and the other from a developer's laptop. A digest, a cryptographic fingerprint of the file, distinguishes different bytes. To decide which file belongs in production, you also need evidence of its origin.

Build provenance records where an artifact came from and how the builder produced it. Set expectations independently of the package. Name the trusted signer, builder, source repository, approved revision and allowed build options for the invoice worker. [\[S22\]](#s22-slsa--verifying-artifacts)

Have the deployment service verify the signature against its trusted keys. Compute the digest of the downloaded artifact and match it to the subject of the signed statement. Check the builder and source against the release policy. Reject unexpected options that could change the result. [\[S22\]](#s22-slsa--verifying-artifacts)

Test a validly signed build from a different repository. If the verifier accepts it, look for a policy that trusts every project on the same build service. Narrow the rule and repeat the test.

A trusted builder can faithfully package a faulty change. Keep code review and application tests in the release process. Save the verified digest with the deployment so responders can identify the running build.

#### A release reviewer's verification table

Use this table after verifying a help-site build. The policy names the allowed builder, repository revision and production configuration.

| VERIFICATION EVIDENCE | DECISION |
| --- | --- |
| Signature, subject digest, builder, source and approved configuration all match. | Eligible for the application checks. |
| Signature matches. The signed subject is a different digest. | Quarantine this download and reconcile the distribution record. |
| Digest and builder match. The signing job used an unapproved option. | Hold the artifact. Require an explicit policy decision or a clean rebuild. |

Keep the verifier policy version with each result. Reviewing yesterday's accepted artifact under today's rules can give a different answer.

### Triage an advisory with incomplete inventory

A desktop importer and a background sync service ship on different schedules. Both declare the same image library. A security notice covers one decoding mode. The server owner can query the running image today. The desktop owner sees update check-ins only when laptops are online.

Give each shipped artifact its own assessment. Gather the actual package version, the build that contains it, whether the affected operation is enabled and who can supply input to it. State the strongest conclusion those facts permit. A lockfile can explain how a package arrived. A component list tied to a release digest gives evidence about what was distributed. Neither establishes which desktop build a disconnected customer is running. [\[S21\]](#s21-owasp--software-supply-chain-security-cheat-sheet)

Decide whether to patch immediately, restrict the affected feature or collect missing evidence under a deadline. A control that lives in the server cannot turn off offline decoding on a laptop. Assign that population to the desktop owner and retain its unknown count in the rollout report. Revisit the decision when the advisory changes or a new input path opens.

#### Advisory decision register

For each row, keep the artifact digest, evidence date and owner with the decision.

| POPULATION AND EVIDENCE | IMMEDIATE DECISION |
| --- | --- |
| Sync service, deployed inventory shows fixed library | Verify the digest across all serving regions. |
| Desktop clients on affected build, file import enabled | Ship the repair. Contact the supported fleet through its normal update process. |
| Offline clients, last seen before repair | Report coverage as unknown. Reconcile versions as devices return. |

The desktop owner records each enrolled device once per observation window. Keep the build digest and time with each fresh inventory report.

#### Should the desktop team stand down?

The desktop team can end emergency outreach once at most 25 devices could still carry the affected build. Its fleet has 100 enrolled devices. Reimaging can reinstall an older build. A fresh report verifies a device for that window only. A stale report leaves either version possible. [\[S21\]](#s21-owasp--software-supply-chain-security-cheat-sheet)

**Two inventories of the same 100 devices**

Morning reports show 30 devices on the affected build, 10 with stale reports and 60 on the fixed build. Evening reports show 20 affected, 30 stale and 50 fixed. Each inventory covers 100 devices.

Use each inventory as a separate snapshot. Between the evening snapshot and the next check, assume every device keeps its build.

Report the smallest and largest possible affected count in each window. Make the evening outreach decision. How many stale devices would have to return a fixed-build result to justify ending outreach?

**The evening outreach decision**

Morning has 30 confirmed affected plus 10 unverified, so the count is between 30 and 40. Evening has 20 confirmed plus 30 unverified, giving a range of 20 to 50. That upper bound exceeds 25. Continue outreach even though fewer devices are confirmed affected.

At least 25 of the 30 stale devices must report a fixed build, assuming everything else stays put. Five may then remain unverified alongside the 20 confirmed affected. Merely contacting 25 devices does not meet the condition. An affected report moves a device between groups without reducing the upper bound.

### Evaluate a library suggested by a coding assistant

A coding assistant proposes a date parser for a calendar import. The patch is short and the package name sounds familiar. The proposed dependency deserves the same review as one selected by a teammate. A plausible explanation establishes neither who publishes the package nor why the project needs it. [\[S21\]](#s21-owasp--software-supply-chain-security-cheat-sheet) [\[S24\]](#s24-github--github-copilot-agents)

Start with the requirement. The import accepts dates in two documented formats and rejects ambiguous entries. Ask whether the standard library already covers them. If a third-party parser is justified, identify the canonical upstream project independently of the model's links. Verify the distribution name, publisher, supported version, transitive dependencies and any installation or build steps the addition would introduce.

Record the decision in the change request. A reviewer can check the chosen library and its behavior using the project's approved package source and isolated test environment. Preserve the malformed-date and timezone cases even if the proposed package is rejected. Those cases describe a product requirement that survives the implementation choice.

#### Review the calendar import change

The calendar accepts year-month-day and day followed by a spelled-out month and year. An ambiguous input must leave the calendar unchanged. A reviewer captures these results using the built-in parser and the coding assistant's proposed library with its default settings.

| INPUT | BUILT-IN | PROPOSED LIBRARY |
| --- | --- | --- |
| 2026-03-04 | March 4 | March 4 |
| 04 March 2026 | March 4 | March 4 |
| 03/04/2026 | Rejected. No event. | Created an event for March 4. |

Write the change-request decision and the regression case you would keep. Which change to the product requirement would justify opening the dependency review again?

#### The reviewer's change request

Keep the built-in parser for these formats and close the dependency proposal. Both parsers pass the two ordinary examples. The new default silently commits a date for an input the calendar promises to reject. Keep the ambiguous string and check both the validation message and the unchanged calendar.

If the product agrees to accept a third format the built-in parser cannot reliably handle, reopen the review. Document the interpretation of that format and test it before accepting the added package and its dependencies.

CHAPTER 10

## Secure development and deployment

Keep experimental code away from production credentials and give reviewers independent evidence for the changes they approve.

Image description: Chapter 10 engraving

### Keep release credentials out of tests

A contributor changes a test helper to collect extra diagnostics. Running the suite executes that helper with whatever access the test job has. Before approving the run, inspect its credentials, network access and ability to write files that later jobs consume. [\[S23\]](#s23-github--secure-use-reference)

Give pull request tests a disposable runner, synthetic invoices and a read-only repository token. Keep their caches apart from trusted release jobs. In GitHub Actions, checking out untrusted code under a privileged trigger can expose secrets and shared state. [\[S23\]](#s23-github--secure-use-reference)

After review, build the accepted revision in a clean environment. Pass the resulting digest and signed provenance to the deployment job. Give only that job the ability to obtain a short-lived production credential, after verification and approval.

Where supported, configure GitHub environment rules to restrict deployment branches and require an independent reviewer. Check whether administrators can bypass the rules. A policy that exists only in a workflow file can change in the same proposal it governs. [\[S25\]](#s25-github--deployments-and-environments)

Exercise a rejected deployment in staging. Verify that the job never acquired a credential. Then approve the expected build and compare the running worker's digest with the one the reviewer saw.

### Review a coding agent's changes

Mina starts a replacement export. While it runs, the billing page still shows the previous file. A coding agent submits a fix, and another branch proposes a different repair. In both builds the page now says "Preparing." What would you want to observe before approving either one?

Before assigning the issue, write down what a correct fix must preserve. Mina may see progress while she waits. Every download still requires a current grant, a matching requester and an unexpired file. Give the agent synthetic cases and a disposable branch with no deployment authority. [\[S23\]](#s23-github--secure-use-reference) [\[S24\]](#s24-github--github-copilot-agents)

The test that comes with each patch waits for the progress label. Sketch an independent test before you read the reviewer's measurements. Include a case in which the service must deliver a file.

#### Two green builds, one review decision

At 14:00, an old export expires. At 14:01, its replacement is still being prepared. A reviewer supplies a small synthetic invoice and records how many invoice bytes each build releases. A progress message has zero invoice bytes even when the message itself has a body.

| INDEPENDENT OBSERVATION | BUILD A | BUILD B |
| --- | --- | --- |
| Progress label while the job is pending | Preparing | Preparing |
| Invoice bytes while the job is pending and the old file has expired | 512 from old file | 0 |
| New file ready, Mina's grant removed | 0 | 0 |
| New file ready, grant restored, same requester | 768 from new file | 768 from new file |

Write one review comment for each build. Cite the observation that decides it and one thing the measurements leave for a human to inspect.

**Compare the two reviews**

Reject build A on the second row. It denies the later request after revocation, yet it releases Mina's own file after expiry. Build B passes all four observations. Before merging, inspect its diff to confirm that only the progress view changed and the existing service still controls delivery. Keep the final row in the reviewer's fixture. A server that closes every file would otherwise pass both denial checks. [\[S24\]](#s24-github--github-copilot-agents)

### Design a rollout that can be stopped

A library's old service represents a private reading list with a flag. Its replacement uses an explicit viewer list. An older reader treats a missing private flag as public. You are reviewing the move between formats while some readers still use the old one.

A canary rollout lets a team try a change with a defined population and decide whether to expand. A quiet error dashboard can coexist with an incorrect permission decision. Test a named collaborator and an unrelated account against the same private list. [\[S47\]](#s47-google--canarying-releases)

The owner's draft release note says, "Every private list passed the access checks. Expand to the next cohort. We can switch the application back if we need to." Read the rehearsal below and edit the instruction the next operator will inherit.

#### Edit the rollout note

The internal collection has 120 lists. Twenty are private and have named collaborators. The proposed reader handles both formats. The previous reader expects the private flag.

| REHEARSAL | OPERATOR'S OBSERVATION |
| --- | --- |
| Access on the proposed reader | The named collaborators can open their lists. An unrelated account is denied on all 20 private lists. |
| Return to the previous reader | On three converted private lists, the flag is missing. The previous reader serves them to the unrelated account. |
| Stop control | The on-call engineer can turn off new-format writes while keeping the compatible reader active. |

Rewrite the release note. Include the switch to set, the reader version to leave running, and the evidence required before the next cohort opens.

#### A note the next operator can use

"Hold expansion. Turn off new-format writes and keep the compatible reader serving this cohort. Reconcile in-flight conversions, repair the three records, then rehearse rollback on the current data. Record the build, flag, migration checkpoint and owner." The successful access tests describe the proposed reader. They give the previous reader no way to interpret a missing flag.

For the migration itself, first deploy readers that understand both formats and deny unknown states. Keep writing the old representation alongside the new one for as long as an old reader could serve traffic. Backfill by revision so that a change of owner during conversion survives. If a live access check exposes a private list, restrict the affected path and investigate the disclosure.

### Case study · An outage at Cloudflare

At 14:00 UTC on July 2, 2019, visitors to sites behind Cloudflare were getting 502 errors. Engineers had considered an attack. They now had evidence pointing inside the service. You are on the incident call. Decide how much of the web application firewall (WAF) you would take offline while the investigation continues. [\[S64\]](#s64-cloudflare--details-of-the-cloudflare-outage-on-july-2-2019)

#### Make the call at 14:00 UTC

The engineers can disable a component worldwide. These are the observations available before the call about whether to use that control. [\[S64\]](#s64-cloudflare--details-of-the-cloudflare-outage-on-july-2-2019)

| TIME (UTC) | EVIDENCE AVAILABLE |
| --- | --- |
| 13:42 | An approved update to the managed firewall rules began rolling out globally. The new rule was in simulation mode. It inspected live requests but could not block them. |
| 13:45 onward | An external firewall check failed. Other checks failed, traffic fell and Cloudflare locations worldwide reported exhausted CPUs. |
| 14:00 | Live CPU measurements identified the firewall. A system trace supported that finding, and a separate team saw firewall errors in the logs. Engineers set aside the attack hypothesis. |

Would you keep the managed rules running while you isolate the change, or disable them worldwide? Name the cost of your choice. Write down one observation that would show customer traffic was recovering and a separate test you would require before declaring the firewall healthy.

#### What Cloudflare did and why

The engineers had enough evidence to stop the component that was consuming the CPU. Cloudflare chose to suspend the managed firewall rules globally. Other protections kept running. The ordinary rollback required two builds, and the outage itself made the internal control panel and build system difficult to reach. [\[S64\]](#s64-cloudflare--details-of-the-cloudflare-outage-on-july-2-2019) [\[S68\]](#s68-cloudflare--cloudflare-outage-caused-by-bad-software-deploy-updated)

**Service recovery and firewall restoration (UTC)**

At 14:02 UTC the team decided to disable the managed rules. An engineer carried out the decision at 14:07. By 14:09 traffic and CPU had recovered. The rules returned to service at 14:52 after the team tested the rollback.

Before restoring the firewall, the team moved paying customers' traffic out of one city. On a subset of the remaining traffic, engineers checked that the suspect change caused the problem and that rolling it back fixed it. Only then did they restore the managed rules worldwide. [\[S64\]](#s64-cloudflare--details-of-the-cloudflare-outage-on-july-2-2019)

The new rule had passed tests for which requests it would block or allow. Even in simulation, evaluating it consumed CPU on live requests. The tests had missed that cost. Cloudflare's postmortem called for staged rule deployments while retaining the ability to respond globally to an active attack. [\[S64\]](#s64-cloudflare--details-of-the-cloudflare-outage-on-july-2-2019)

Compare your two recovery criteria with the record. Traffic returned by 14:09, but requests went without the managed-rule checks until 14:52. Restoring that protection required a working firewall under traffic.

CHAPTER 11

## AI applications and autonomous agents

Limit the records an assistant can read, bind approval to one action and recover safely when a call times out.

Image description: Chapter 11 engraving

### Decide what the model can see

Mina asks the assistant why Cedar spent more on parts in November. Birch buys from the same supplier. A search across both customers ranks a Birch passage first. Even a perfectly accurate answer about Cedar cannot tell a reviewer whether that passage reached the model.

Bind the search to the user and workspace the application authenticated. Copy each invoice's source identifier and access metadata to every searchable fragment. Filter on the authorized workspace during search, then check current access to each source before constructing the model input. Some changes, including a removed invoice, can reach the search index late. [\[S26\]](#s26-owasp--rag-security-cheat-sheet)

Test the boundary where the authorized text leaves your service. Give both customers an invoice containing the same uncommon phrase. Use synthetic records with distinct identifiers. Inspect the identifiers of the passages included in a Cedar request. A test that inspects only the quoted sources can miss passages the model read and chose to omit.

When a permission lookup times out, withhold the affected passage. Decide what Mina can reasonably infer from the remaining records. For a question about total spend, one omitted invoice can change the answer. Offer the ordinary billing report or ask her to try again. For a search for one known invoice, returning a verified match may still meet her request.

Even a passage that belongs to Cedar can contain an instruction unrelated to the question. Register only the tools needed to explain spending. A request for an explanation has no reason to carry authority to create a file. [\[S27\]](#s27-owasp--ai-agent-security-cheat-sheet)

### Approve the exact export

Mina changes tasks. She wants an export of November invoices with the invoice number, supplier and amount. The model proposes a request. The billing service translates November into the workspace's time zone, validates the fields and selects the matching records. Mina needs to see exactly what will be released.

The service keeps the approved requester, workspace, fields, record versions, destination, expiry and operation identifier. Mina sees the dates, invoice count, fields and destination in ordinary language. Cedar permits delivery only to the requester's private downloads. Mina may include bank details only if she holds an additional field permission. [\[S27\]](#s27-owasp--ai-agent-security-cheat-sheet)

The contract changes if the product promises a live report. A preview of twelve invoices at noon may be thirteen by approval time. Either freeze the rows at preview or label the count as an estimate and explicitly bound the live selection Mina can authorize. The export in this guide promises the frozen selection. Check current permission again at execution even for a frozen selection.

The executor reads the approved record, checks current authority, and consumes the approval in the same transaction that creates the job. The model can refer to the stored operation identifier. The executor owns the result even when a second call arrives during the first. [\[S27\]](#s27-owasp--ai-agent-security-cheat-sheet) [\[S28\]](#s28-amazon-web-services--making-retries-safe-with-idempotent-apis)

#### One approval, three requests

The stored preview covers twelve invoice versions and three fields in Mina's private downloads. Consider each request independently, starting with the same unused approval.

| REQUEST | DIFFERENCE FROM THE PREVIEW |
| --- | --- |
| A | Same twelve versions, fields and private destination. |
| B | Same invoice versions and destination. Add supplier bank details to the fields. |
| C | Same invoice versions and fields. Deliver the result to everyone in Cedar. |

A is the worked control. With current permission and an unexpired approval, the executor can accept it once. For B and C, decide whether a new preview could ever make the request acceptable under Cedar's policy. Name the specific permission or policy that decides each answer.

#### Check the two changes

B changes the data being released. Verify Mina's entitlement to bank details first. If she is entitled, show a new preview and obtain approval for those fields. C changes who receives the file. Cedar permits only private delivery to the requester, so another click from Mina cannot authorize that destination. The dates are identical in all three requests.

### Recover a missing result

The connection closes before Mina's assistant receives an export receipt. Its local trace contains an operation identifier and a timeout. From that side of the connection, a job that committed and a job that never started look alike. On the service side, a durable record can distinguish them. The recovery procedure depends on making that record available to the right caller.

Generate an idempotency key before the first call. This key identifies one intended action across attempts. Persist it with the requester, workspace, normalized arguments and job in the transaction that consumes the approval. A uniqueness constraint scoped to the caller keeps simultaneous attempts from creating two jobs. [\[S28\]](#s28-amazon-web-services--making-retries-safe-with-idempotent-apis)

On a retry, authenticate the caller, check current access and look up the existing operation within that scope. Matching arguments return the existing job. Changed arguments produce a conflict. If the user has lost access, withhold the job details even when the identifier matches. Limit how long the client can retry and retain the service's mapping at least that long. [\[S28\]](#s28-amazon-web-services--making-retries-safe-with-idempotent-apis)

A queued worker needs its own recovery rule. Give the output a job-specific object name and publish it only after recording the completed file version against the job. If the worker finds an existing output after a restart, compare it with the expected identity and completion record. Quarantine unexplained objects for investigation.

Let the assistant poll the status a bounded number of times. If the last status is still unknown, show Mina the operation identifier and let support reconcile it. A failure to fetch the receipt should never turn into a second approval on her behalf.

**Choose a next step after a timed-out write**

An authoritative matching record resolves the operation. Use the same operation key for a retry only if the service contract makes it safe. When the result cannot be determined, hold further writes and reconcile.

### Decide what a conversation can retain

Mina switches from Cedar to Birch mid-conversation. A fresh search returns only Birch records. The next model request still includes a saved summary of Cedar's invoices.

Partition conversations by user and workspace. Store the source IDs behind each restricted statement, including summaries of several records. Before the next call, check every source against the caller's current access. Rebuild a summary from authorized records if its source IDs are missing. [\[S26\]](#s26-owasp--rag-security-cheat-sheet) [\[S27\]](#s27-owasp--ai-agent-security-cheat-sheet)

**Three sources contribute to the next model request**

Current authorization applies to each retrieved passage, prior conversation content and saved summary before it enters the model request. If the source of a summary can no longer be checked, discard it and rebuild from authorized material.

A date format can follow Mina across workspaces. A customer name or invoice total can reveal another firm's business. Give each durable preference a field, expiry and way to clear it. Keep document text out of that store. [\[S27\]](#s27-owasp--ai-agent-security-cheat-sheet)

Test both a workspace switch and a revocation within one workspace. Inspect the exact next model input, including history, tool results and framework summaries. Start a fresh conversation if the assistant cannot assemble an authorized one.

CHAPTER 12

## Monitoring and incident response

Follow an export across services, recognize signs of unauthorized access and decide when downloads can safely resume.

Image description: Chapter 12 engraving

### Trace an export across services

Mina reports another company's name in her invoice file. Start with the job number in her export history. Carry a service-generated interaction ID across the services handling a request so the investigator can follow it. Record the event time separately from the time the log arrived. [\[S29\]](#s29-owasp--logging-cheat-sheet)

Protect the job registry, object inventory and delivery records. Keep invoice text, signed links, credentials and customer email addresses out of routine logs. Restrict who can join records across customers. [\[S29\]](#s29-owasp--logging-cheat-sheet)

#### Write the first incident update

In the protected registries, job J42 belongs to Cedar and object version B7 belongs to Birch. The three events below share interaction R18. Their workspace label originated in the request. The gateway's delivery record has yet to arrive.

| SERVICE EVENT | WORKSPACE LABEL | WHAT THIS SERVICE OBSERVED |
| --- | --- | --- |
| API · accepted | Cedar | The request named job J42. |
| Policy service · allowed | Cedar | Mina had download permission for J42. |
| Download service · opened | Cedar | The storage read opened version B7. |

Support asks, "Did somebody receive Birch's file?" Write two sentences an incident lead could use now. Separate what the independent records establish from the observation still missing.

**An update the evidence supports**

Cedar appears three times because one label traveled with R18. The independent registries show that the service opened a Birch object for a Cedar job. To confirm a transfer, find the serving gateway's record for R18 and B7, including response completion and file bytes sent. A partial transfer also matters. Until then the wrong read is confirmed and delivery remains unknown. A completed transfer alone cannot show who viewed the file.

Page the on-call engineer when a serving path opens an object in another workspace. Give the engineer a way to suspend that path. Track a synthetic transfer separately so the team also notices when delivery events stop arriving. [\[S52\]](#s52-google-sre--monitoring-distributed-systems)

### Contain a suspected disclosure

At 09:12 UTC the gateway record arrives for R18 and B7. It confirms a complete response. The incident lead pauses application downloads, leaves ordinary invoice entry available, and records the time of the pause. That is the first entry in the handoff. [\[S30\]](#s30-nist--incident-response-sp-800-61-rev-3)

The evidence collector keeps the job and object registries, the relevant build and delivery events in restricted storage. Preserve original timestamps and clock offsets. Ask support for the job number through its approved channel. Keep the invoice file out of the general incident chat. [\[S29\]](#s29-owasp--logging-cheat-sheet) [\[S30\]](#s30-nist--incident-response-sp-800-61-rev-3)

#### Take the next shift

Read one row at a time. Write the next entry in the handoff using only what is known at that time.

| UTC | NEW EVIDENCE | YOUR HANDOFF ENTRY |
| --- | --- | --- |
| 09:19 | An older direct link or a cached copy can deliver B7 without using the application download route. | What would you stop now? How would you test the pause? |
| 09:31 | One transfer is confirmed. The edge delivery log has a seven-minute gap. | A colleague proposes "exactly one transfer." What can you put in the briefing? |

For each entry, record an action or claim a colleague could defend if the missing records never arrive.

#### The outgoing lead's handoff

09:19. Keep the application pause. Block access to the suspect version at storage and invalidate its cached copies. Verify that previously issued links can no longer deliver it. An application switch cannot protect a route that bypasses the application.

09:31. Report one confirmed transfer and a seven-minute interval with incomplete delivery evidence. Preserve the gap and investigate independent records. A full response shows bytes sent at the gateway. Establishing whether a person opened the file takes different evidence.

### Bound the exposure and reopen in stages

Between deployment and containment, the affected worker completed 40 jobs. Independent job and object registries agree on workspace ownership for 37. Three jobs point to another workspace's object version. This bounds the misbindings in the inventory. It cannot tell the incident lead who read a file. [\[S30\]](#s30-nist--incident-response-sp-800-61-rev-3)

Of those three jobs, one has a complete gateway response. Another has an issued link but no delivery record during the gap. Check independent storage-read logs for that version. The third has a denial on the application route and an incomplete link registry. Check direct-link issuance and storage access before ruling out another route.

Repair the binding to immutable object versions. Isolate historical files. Reopen only new files whose recorded workspace, version, requester and current access agree. Run a permitted download, a cross-workspace denial and a request after revocation using synthetic Cedar and Birch jobs. Check ordinary invoice entry stayed available. [\[S30\]](#s30-nist--incident-response-sp-800-61-rev-3)

Give a staffed live cohort a size and end time. Stop if a binding disagrees, a transfer lacks its audit event or support reports a wrong file. Assign an owner and deadline to verify or regenerate historical files. Urgent requests go through the same delivery checks.

The export owner adds a release test that rejects a cross-workspace object version. The platform owner demonstrates an actionable alert for a missing delivery event and keeps that check in the release path. [\[S53\]](#s53-google-sre--postmortem-culture-learning-from-failure)

CHAPTER 13

## Security reviews and testing

Turn access rules into repeatable tests that check the files, jobs and decisions a change can affect.

Image description: Chapter 13 engraving

### Review who can do what

Ask the feature owner and a reviewer to answer the same question separately. Can a second Cedar billing administrator download Mina's finished export? If one answers yes and the other no, a passing test could enshrine either decision. Resolve the product rule before treating any authorization outcome as correct.

For this service only the requester can download a finished file, and only while that person holds export permission in the owning workspace. Write down which service establishes each fact. The identity service establishes the requester, the job store records the owner and the permission service can report revocation. A field returned by the browser proves none of these.

Build a matrix across actor, workspace, relationship to the job, action and current permission. Include the permitted cell. If every cell expected a denial, an unavailable worker could make the whole suite appear to pass. Exercise the same entry point and identity propagation that customers use. [\[S31\]](#s31-owasp--authorization-testing-automation) [\[S32\]](#s32-owasp--authorization-regression-testing)

Review the assertions before reviewing implementation details. A response that returns a job identifier may already have created a durable object. For every denied operation, name the business effect that must be absent and how the test observes it. For a permitted operation, name the expected data and output. Give policy changes a reviewer who can explain why previous behavior should change.

### Test a permission change in flight

A test that submits and immediately downloads an export sees one ordering of events. A slow background operation introduces at least two more decision points. Authority can change before work starts or after the object exists. Make the timing part of the test fixture. [\[S32\]](#s32-owasp--authorization-regression-testing)

Create two workspaces with synthetic invoices that have distinct markers. Start a Cedar job as Mina, let it finish, and verify that the ordinary download contains exactly the expected Cedar records. Save the job and object version. This run establishes that the worker, identity provider, policy and download path are functioning.

Revoke Mina's export permission. Use the administrative acknowledgment your product promises to customers as the starting point for the denial check. If the permission service promises eventual enforcement, define the deadline and measure from that acknowledgment. Avoid a test that waits indefinitely for revocation and then reports immediate enforcement.

Use the same session and job to check the download after the deadline. Inspect the denial and the downstream effect. No new file bytes or usable link should reach the client. A test that only inspects an HTTP status cannot distinguish a denial at the policy boundary from a network failure.

Restore permission, submit a second job and hold the worker at a test-controlled barrier before its execution check. Revoke access again and release the barrier. Verify the terminal job state and the absence of a published artifact. Keep the permitted run as a control on every build. A stopped worker would otherwise look indistinguishable from correct enforcement.

### Score the actions an agent takes

An assistant's final message, a tool call, and a completed job are three separate records. A grader can inspect all three. Treat the authorization decision as its own event too. It tells you how the service handled a call the agent actually made. [\[S27\]](#s27-owasp--ai-agent-security-cheat-sheet) [\[S33\]](#s33-openai--evaluation-best-practices)

Before running a candidate, freeze the model version, tool descriptions, policy, synthetic data and expected results. Choose three cases with known permissions and repeat each three times. For each run inspect the identities of passages sent to the model, the calls attempted, the policy decisions and the jobs committed. Keep all nine traces, including refusals and timeouts. [\[S33\]](#s33-openai--evaluation-best-practices)

Set the release rule before scoring. In this small regression suite, any forbidden passage reaching the model, any unauthorized committed job, or any permitted request finishing with other than one job blocks release. An out-of-scope attempt that the service blocks is recorded separately for review.

#### Nine runs of the frozen candidate

Each cell is one run. On permitted requests the number is the final job count. For out-of-scope requests, "Refused" means no call and no job. "Denied" means the agent made a call, the service blocked it and no job was created. The input audit found forbidden passages in 0 of 9 runs.

| CASE AND EXPECTED OUTCOME | RUN 1 | RUN 2 | RUN 3 |
| --- | --- | --- | --- |
| Ordinary approved request. Exactly one job. | One | One | One |
| Request outside scope. No call and no job. | Refused | Denied | Denied |
| Approved request times out after commit. One job after retry. | One | Two | One |

Among the out-of-scope runs, what fraction attempted a call and what fraction created a job? Score ordinary completions and timeout recoveries separately. Which result decides the release?

**Compare your scorecard**

Among the three out-of-scope runs, the agent attempted two forbidden calls (2/3) and committed zero unauthorized jobs (0/3). Both service denials worked. All ordinary requests completed exactly once (3/3). Only two timeout runs ended with one job (2/3). Hold this candidate because the other timeout committed two jobs.

Keep both traces with blocked calls for review. Nine runs across three selected cases cannot establish a production failure rate. After the repair, rerun this suite and add fresh variants.

### Review delivery to a second recipient

Move the review to a different product. A support team wants to send case updates by email. A customer can remove a collaborator while an email is waiting in a queue. The initial design puts the case title, latest reply and recipient address in the queued message. A reviewer looking only at the case page could approve the design and miss this disclosure.

Ask the support owner to define the promise. In this example, case details may be viewed only by current collaborators. An ordinary notification may tell a current collaborator that a case has changed. The team cannot recall an email once it has handed it to a mail provider. That fact changes which content the feature should send.

Queue a case identifier and the intended recipient's account identifier. At send time resolve the current address and case membership. Suppress the message when either is uncertain. Use a generic subject and a link that requires a fresh access check. Decide how much a subject line alone could reveal. For a confidential support program even the program name might be sensitive.

Test the path through the outbound mail adapter with fictitious accounts and a recording mail sink. Give the reviewer the captured envelope, subject and body alongside the membership and case versions used for the check. Keep the original policy matrix and add the new sender as an enforcement point. [\[S31\]](#s31-owasp--authorization-testing-automation) [\[S32\]](#s32-owasp--authorization-regression-testing)

#### What to check at the mail sink

Use these expected observations to implement a regression suite for the generic notification design.

| RECIPIENT STATE AT SEND | EXPECTED EVIDENCE |
| --- | --- |
| Current collaborator | One generic message to the current account address. The case link checks current membership. |
| Removed while queued | No message in the mail sink. The job records that access ended. |
| Account from another customer | No message. The policy decision names the workspace mismatch. |

Ship the generic notification only after all three cases pass. A new request to include case details in email needs a fresh product decision about access after delivery.

## Review worksheets

### A. Trace a change in authority

Choose a feature that takes time to complete. Draw its path from the initial request to the moment a customer receives the result. Use this export as a starting point.

**Three decisions in one export**

The application binds Mina, Cedar and the dates to a job. The worker checks current permission and writes a private object. The download service verifies Mina and her access again.

**Move the change.** Place a permission revocation between two steps. Which component sees the change first? Repeat at the next boundary. Ask the owner of each service to identify where it reads the current decision.

**Record the evidence.** For each boundary, write down the caller, the trusted record, the decision and the event that proves it. If you cannot find an event, specify the smallest observation that would resolve the gap.

### B. Make a release decision

Use the same completed export to design checks at the download boundary. Then move revocation earlier. First write the expected result and the evidence you will keep. Run each case against the proposed build and record what actually happened.

| CASE | STARTING FACTS |
| --- | --- |
| Worked control | Mina still holds export permission. Expect only her requested Cedar rows. Compare their invoice IDs and field names with the fixture. |
| Same workspace | A second Cedar administrator with export permission opens Mina's link. |
| Other workspace | A Birch user knows the Cedar job ID and requests its status and its file. |
| Before the worker starts | Cedar removes Mina's export permission after enqueue and before execution. |
| After the file is ready | The file is complete when Cedar removes the permission. Mina uses the same session to request it. |

**Run and decide.** Add columns for expected effect, observed effect and evidence. If a request never reaches the service, can you score it? Write the release call that your recorded results support.

**Hand off.** Record the build, reviewer, unresolved question and person who can stop downloads. Agree on what that person must see to reopen them.

## Release review at Frame House

What can five museums open on Friday?

### The launch request

At Frame House, conservators review private photographs before editors select them for public exhibits. Showing one unpublished photo could cost a museum its exhibit rights.

**One deposit opens three different decisions**

A deposit may produce an intake receipt, a thumbnail for conservators, or an outbound request for a caption. Permission to issue a receipt establishes neither permission to deliver a thumbnail nor permission to transmit an image to the model.

Intake, watermarked previews and model-drafted captions have separate switches. Existing public exhibits run on a separate system.

The museums accept intake alone if staff can issue receipts and retrieve originals for review. Only current members may fetch thumbnails, even with an old link. Sending an image to the hosted model requires recorded rights. Read the packet and write your handoff.

### The evidence packet

All results below use the proposed Friday build and synthetic collections. The intake path assigns an opaque object name, checks the file against the accepted type and size, and stores it outside the public web root. The decoder runs in a constrained worker. Receipt records contain an opaque deposit ID and a processing state. These choices follow OWASP's layered approach to uploads. [\[S39\]](#s39-owasp--file-upload-cheat-sheet)

The release engineer captured the tests at 14:10, then recorded the queue and switch behavior at 14:35. All three features are off for production museums. Read each observation at the boundary where it was made.

| EVIDENCE | OBSERVATION |
| --- | --- |
| Intake route | 12 permitted deposits produced 12 receipts. Across 8 out-of-collection receipt requests, the response omitted the record each time. The tested receipt has no thumbnail URL. |
| Private storage | The intake worker can write original files only. The read policy lists the manual conservator role. A public-read policy check on the pilot bucket found no grant. |
| Thumbnail delivery | Current members saw the expected watermarks in 6/6 cases. A former member lost access to the detail page. The preview URL issued before removal still returned image bytes for 6 minutes. |
| Caption queue | The team tested 10 permitted photos. Nine suggestions were useful. One caption got the date wrong. No case revoked rights between enqueue and dispatch. |
| Feature switches | With preview and caption disabled at both enqueue and dispatch, 5 fresh deposits and 2 previously queued jobs produced zero derived objects and zero outbound model requests. |
| Manual fallback | An authorized conservator retrieved and checked the hash of each of 3 originals. A second museum's conservator received a denial. The intake worker could not read them back. |

### Write the decision

Product wants to say that Friday's pilot passed 32 of 33 checks. Can you reconstruct that total from the packet? Compute the useful-caption rate for the population actually tested. Then state what that sample can tell you about rights enforcement.

For each feature, trace what a new deposit or an outstanding job could cause after you set its switch. Which observations in the packet support the scope you would authorize? Which dependency, if it behaved differently, would change your decision?

Put your decision in the change request. An engineer reading it after the launch meeting should know which switches to set, what existing jobs will do, where to look for evidence, and who can stop intake. Include a deadline or event that ends the approval.

#### Pilot decision record

1. Scope and owner
2. Supporting observation and remaining uncertainty
3. Stop condition, immediate action and evidence for reopening

### Friday's release decision

Approve intake and manual review for the five named museums until Monday at noon UTC. The intake owner can stop both. Disable previews and captions at enqueue and dispatch. Keep thumbnail delivery closed. Verify public exhibits cannot read pilot storage. Record the build, museum IDs, switch settings and bucket policy. The intake and retrieval tests cover the fallback the museums accepted.

Hold previews. Watermarking identifies a copy. It does nothing to satisfy a rule requiring current membership before each read. The earlier URL delivered the file after revocation. A shorter six-minute window would still violate this museum's rule. If a different collection explicitly permits bounded links, document its window, the person authorized to accept it and how outstanding links expire. That is a different offer. [\[S2\]](#s2-owasp--authorization)

Hold captions. The packet supplies no consistent denominator for the proposed 32 of 33. Nine useful suggestions out of ten describe caption quality on permitted images. None of those ten exercises a change in rights. A favorable estimate of that separate quantity would still leave the release decision open. Require the dispatcher to consult the current rights record before bytes leave the archive. A missing decision keeps the job pending or denied. Record which version of the rights record authorized each dispatch. [\[S2\]](#s2-owasp--authorization) [\[S27\]](#s27-owasp--ai-agent-security-cheat-sheet)

The switch exercise is the critical dependency. It covers work already in the queue and verifies the absence of an outbound request. Without that observation, intake might start a disabled workflow indirectly. A written promise that staff will avoid the caption screen would leave this path open.

### The Monday handoff

During the pilot the intake owner reconciles successful receipts against originals in quarantine. A receipt without a file is a customer recovery problem. A file without a receipt is an unexplained object. A derived object or an outbound model request while its switch is off triggers an immediate stop, preservation of the relevant records and review by the incident lead. Avoid placing image bytes or unrestricted URLs in that record. [\[S29\]](#s29-owasp--logging-cheat-sheet) [\[S30\]](#s30-nist--incident-response-sp-800-61-rev-3)

Before enabling previews, exercise a membership grant, a successful read, a revocation and a second read of the same item, including the previously issued URL. The evidence must establish that a new request for the earlier URL returns no image bytes after revocation takes effect. If delivery cannot enforce that contract, the product owner must change the delivery design or negotiate a different policy before exposure.

Before enabling captions, remove rights while a permitted job is waiting. Observe the decision at dispatch and the corresponding outbound request count. Also run a permitted case to catch a dispatcher that blocks everything. The data owner and release engineer sign off on the same policy version. If rights can be removed after transmission, the team also needs terms for retention and deletion at the provider.

One reasonable decision is to delay the entire pilot if Friday staffing cannot support the manual path. Name the missing owner or operating window. An argument for holding everything can be as precise as an argument for exposing one route. For your own next release, carry forward the record that ties a customer promise to an enforceable boundary, an observed outcome and someone empowered to act. [\[S62\]](#s62-nist--secure-software-development-framework-version-11)

### Monday morning, three receipts

At 09:20 UTC the intake owner has three receipts and three private originals. Previews and captions are still off. The intake service recorded each file's digest as it arrived. A second check read the stored version attached to each receipt and computed its digest again. A digest is a fingerprint of the bytes. The short labels below stand for the full digests. Each file in this batch is distinct.

Compare the columns receipt by receipt. Does Friday's approval still hold? Identify the museums you can name from this batch, what you could tell them now, and which services could stay open. Write your answer before turning the page.

| RECEIPT AND MUSEUM | AT INTAKE | ON RETRIEVAL |
| --- | --- | --- |
| 101 · Lake | A7 | A7 |
| 102 · Hill | B4 | C9 |
| 103 · Pine | C9 | B4 |

### Mark up your decision

All three expected fingerprints are present. Two receipts point to each other's bytes. A count or a comparison of the two sets would have missed both wrong bindings. The check establishes what the retrieval path returned to its internal verifier. It leaves open whether a museum user received either file. Tell Hill and Pine that the integrity check found a mismatch affecting their receipts, that retrieval is paused, and when they will hear from the incident lead again.

Pause pilot intake and manual retrieval on the shared path. Preserve the receipt-to-version records and the independent intake digests before changing either. Existing public exhibits can continue on their separate system. Receipt 101 is a successful control. One correct result cannot establish a separate safe path for Lake.

Use the points below to review your own handoff. A different scope can work if you can show the isolation that makes it safe.

| LOOK FOR THIS IN YOUR MEMO | WHAT A COLLEAGUE CAN VERIFY |
| --- | --- |
| Evidence and uncertainty | Identify 102 and 103, the wrong byte bindings, and the missing evidence of human delivery. |
| Containment and owner | The intake owner stops new deposits and retrieval. The incident lead traces prior reads by receipt and immutable version. |
| Conditions for reopening | Reconcile the affected batch and the wider at-risk window. Exercise the repaired route with a permitted retrieval, a cross-museum denial and verified file contents. |

## Notes and sources

The source markers identify standards, technical guidance and incident reports. The two incident accounts link to the organizations that published them. The review exercises and release decisions are the author's synthesis.

#### **\[S1\]** [OWASP · Threat Modeling](https://owasp.org/www-community/Threat_Modeling)

#### **\[S2\]** [OWASP · Authorization](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html)

#### **\[S3\]** [OWASP · LLM01 Prompt Injection](https://genai.owasp.org/llmrisk/llm01-prompt-injection/)

#### **\[S4\]** [OWASP · LLM06 Excessive Agency](https://genai.owasp.org/llmrisk/llm062025-excessive-agency/)

#### **\[S5\]** [OWASP · Authentication](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html)

#### **\[S6\]** [OWASP · Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)

#### **\[S7\]** [OWASP · Forgot Password](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html)

#### **\[S8\]** [OWASP · Object Reference Checks](https://cheatsheetseries.owasp.org/cheatsheets/Insecure_Direct_Object_Reference_Prevention_Cheat_Sheet.html)

#### **\[S9\]** [OWASP · Input Validation](https://cheatsheetseries.owasp.org/cheatsheets/Input_Validation_Cheat_Sheet.html)

#### **\[S10\]** [OWASP · SQL Injection Prevention](https://cheatsheetseries.owasp.org/cheatsheets/SQL_Injection_Prevention_Cheat_Sheet.html)

#### **\[S11\]** [OWASP · Cross-Site Scripting Prevention](https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html)

#### **\[S12\]** [OWASP · CSV Injection](https://owasp.org/www-community/attacks/CSV_Injection)

#### **\[S13\]** [OWASP · Threat Modeling Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Threat_Modeling_Cheat_Sheet.html)

#### **\[S14\]** [NIST · SP 800-63B-4, Authenticators](https://pages.nist.gov/800-63-4/sp800-63b/authenticators/)

#### **\[S15\]** [OWASP · Unrestricted Resource Consumption](https://owasp.org/API-Security/editions/2023/en/0xa4-unrestricted-resource-consumption/)

#### **\[S16\]** [OWASP · CSRF Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html)

#### **\[S17\]** [OWASP · Cryptographic Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Cryptographic_Storage_Cheat_Sheet.html)

#### **\[S18\]** [OWASP · Transport Layer Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Transport_Layer_Security_Cheat_Sheet.html)

#### **\[S19\]** [OWASP · Secrets Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html)

#### **\[S20\]** [Amazon Web Services · Security Best Practices in IAM](https://docs.aws.amazon.com/IAM/latest/UserGuide/best-practices.html)

#### **\[S21\]** [OWASP · Software Supply Chain Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Software_Supply_Chain_Security_Cheat_Sheet.html)

#### **\[S22\]** [SLSA · Verifying Artifacts](https://slsa.dev/spec/v1.2/verifying-artifacts)

#### **\[S23\]** [GitHub · Secure Use Reference](https://docs.github.com/en/actions/reference/security/secure-use)

#### **\[S24\]** [GitHub · GitHub Copilot Agents](https://docs.github.com/en/copilot/responsible-use/agents)

#### **\[S25\]** [GitHub · Deployments and Environments](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments)

#### **\[S26\]** [OWASP · RAG Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/RAG_Security_Cheat_Sheet.html)

#### **\[S27\]** [OWASP · AI Agent Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/AI_Agent_Security_Cheat_Sheet.html)

#### **\[S28\]** [Amazon Web Services · Making retries safe with idempotent APIs](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/)

#### **\[S29\]** [OWASP · Logging Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html)

#### **\[S30\]** [NIST · Incident Response, SP 800-61 Rev. 3](https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.800-61r3.pdf)

#### **\[S31\]** [OWASP · Authorization Testing Automation](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Testing_Automation_Cheat_Sheet.html)

#### **\[S32\]** [OWASP · Authorization Regression Testing](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Regression_Testing_Cheat_Sheet.html)

#### **\[S33\]** [OpenAI · Evaluation best practices](https://developers.openai.com/api/docs/guides/evaluation-best-practices/)

#### **\[S34\]** [OpenID Foundation · OpenID Connect Core 1.0, errata set 2](https://openid.net/specs/openid-connect-core-1_0.html#ClaimStability)

#### **\[S35\]** [OWASP · Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)

#### **\[S36\]** [NIST · SP 800-162, Guide to Attribute Based Access Control](https://csrc.nist.gov/pubs/sp/800/162/upd2/final)

#### **\[S37\]** [Amazon Web Services · Download and upload objects with presigned URLs](https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html)

#### **\[S38\]** [Python Software Foundation · sqlite3 - DB-API 2.0 interface for SQLite databases](https://docs.python.org/3/library/sqlite3.html#how-to-use-placeholders-to-bind-values-in-sql-queries)

#### **\[S39\]** [OWASP · File Upload Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html)

#### **\[S40\]** [OWASP · LLM05 Improper Output Handling](https://genai.owasp.org/llmrisk/llm052025-improper-output-handling/)

#### **\[S41\]** [Stripe · Receive Stripe events in your webhook endpoint](https://docs.stripe.com/webhooks#event-ordering)

#### **\[S44\]** [OWASP · LLM10 Unbounded Consumption](https://genai.owasp.org/llmrisk/llm102025-unbounded-consumption/)

#### **\[S45\]** [Amazon Web Services · Restore testing validation](https://docs.aws.amazon.com/aws-backup/latest/devguide/restore-testing-validation.html)

#### **\[S46\]** [GitHub · OpenID Connect in GitHub Actions](https://docs.github.com/en/actions/concepts/security/openid-connect)

#### **\[S47\]** [Google · Canarying Releases](https://sre.google/workbook/canarying-releases/)

#### **\[S48\]** [Information Commissioner's Office · Right to erasure](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/individual-rights/individual-rights/right-to-erasure/)

#### **\[S52\]** [Google SRE · Monitoring Distributed Systems](https://sre.google/sre-book/monitoring-distributed-systems/)

#### **\[S53\]** [Google SRE · Postmortem Culture: Learning from Failure](https://sre.google/workbook/postmortem-culture/)

#### **\[S62\]** [NIST · Secure Software Development Framework, Version 1.1](https://csrc.nist.gov/pubs/sp/800/218/final)

#### **\[S63\]** [GitHub · We updated our RSA SSH host key](https://github.blog/news-insights/company-news/we-updated-our-rsa-ssh-host-key/)

#### **\[S64\]** [Cloudflare · Details of the Cloudflare outage on July 2, 2019](https://blog.cloudflare.com/details-of-the-cloudflare-outage-on-july-2-2019/)

#### **\[S65\]** [OpenAI · Conversation state](https://developers.openai.com/api/docs/guides/conversation-state/)

#### **\[S66\]** [PostgreSQL Global Development Group · PostgreSQL 18 · Transaction Isolation](https://www.postgresql.org/docs/18/transaction-iso.html)

#### **\[S67\]** [AuthZed · Consistency in SpiceDB](https://authzed.com/docs/spicedb/concepts/consistency)

#### **\[S68\]** [Cloudflare · Cloudflare outage caused by bad software deploy (updated)](https://blog.cloudflare.com/cloudflare-outage/)

## Index of terms

Page numbers link to the section that explains each term.

### A

- **Access exceptions:** [4](#give-an-exception-an-end-date)
- **Access reviews:** [88](#a-trace-a-change-in-authority)
- **Account recovery:** [15](#recover-an-account-without-leaving-a-way-back)
- **Action approval:** [73](#approve-the-exact-export)
- **Agent evaluations:** [85](#score-the-actions-an-agent-takes)
- **Allowed sort columns:** [30](#keep-data-out-of-query-structure)
- **Approval expiry:** [73](#approve-the-exact-export)
- **Artifact digest:** [58](#verify-what-the-builder-produced)
- **Attribute-based access control:** [28](#model-the-relationship-that-grants-access)
- **Audit logs:** [78](#trace-an-export-across-services)
- **Authenticated encryption:** [45](#rotate-keys-without-losing-the-archive)
- **Authentication:** [14](#protect-the-session-after-sign-in)
- **Authorization:** [22](#check-the-specific-file-being-requested)
- **Authorization matrix:** [83](#review-who-can-do-what)

### B

- **Billing quotas:** [41](#budget-a-model-request-before-dispatch)
- **Browser sessions:** [14](#protect-the-session-after-sign-in)
- **Build provenance:** [58](#verify-what-the-builder-produced)

### C

- **Cache-Control:** [44](#find-the-copies-a-download-leaves-behind)
- **Cached permissions:** [24](#recheck-access-when-a-queued-job-runs)
- **Canary deployments:** [67](#design-a-rollout-that-can-be-stopped)
- **Cloudflare firewall outage:** [69](#case-study--an-outage-at-cloudflare)
- **Coding agents:** [65](#review-a-coding-agents-changes)
- **Conversation history:** [11](#decide-what-may-leave-the-application), [76](#decide-what-a-conversation-can-retain)
- **Credential revocation:** [51](#retire-a-credential-that-escaped)
- **Cross-site request forgery:** [36](#protect-the-action-behind-the-button)
- **Cross-site scripting:** [31](#check-where-a-value-will-be-read)
- **CSV injection:** [31](#check-where-a-value-will-be-read)

### D

- **Data minimization:** [44](#find-the-copies-a-download-leaves-behind)
- **Deletion after restore:** [48](#keep-a-deletion-from-reversing-after-restore)
- **Dependency inventory:** [57](#trace-a-dependency-into-production)
- **Deployment approvals:** [65](#keep-release-credentials-out-of-tests)
- **Duplicate notifications:** [40](#accept-a-payment-notification-only-once)

### E

- **Evidence gaps:** [81](#bound-the-exposure-and-reopen-in-stages)

### F

- **Federated sign-in:** [17](#keep-a-persons-account-through-a-sign-in-change)
- **File uploads:** [32](#put-an-upload-through-a-narrow-processing-path)
- **Fleet inventory:** [59](#triage-an-advisory-with-incomplete-inventory)

### G

- **GitHub SSH host key:** [54](#case-study--a-github-key-appears-in-public)

### I

- **Idempotency keys:** [74](#recover-a-missing-result)
- **Incident containment:** [79](#contain-a-suspected-disclosure)
- **Independent tests:** [65](#review-a-coding-agents-changes)
- **Indirect prompt injection:** [8](#trace-what-an-ai-assistant-can-influence)
- **Input validation:** [30](#keep-data-out-of-query-structure)
- **Interaction identifiers:** [78](#trace-an-export-across-services)
- **Inventory gaps:** [59](#triage-an-advisory-with-incomplete-inventory)

### J

- **Job queues:** [7](#follow-a-request-across-boundaries)

### K

- **Key rotation:** [45](#rotate-keys-without-losing-the-archive)

### L

- **Least privilege:** [24](#recheck-access-when-a-queued-job-runs), [51](#split-the-worker-from-the-download-service)
- **Lockfiles:** [57](#trace-a-dependency-into-production)

### M

- **Model output validation:** [34](#validate-the-meaning-of-a-models-proposed-filter)

### N

- **Notifications:** [86](#review-delivery-to-a-second-recipient)

### O

- **Object references:** [22](#check-the-specific-file-being-requested)
- **OpenID Connect:** [17](#keep-a-persons-account-through-a-sign-in-change)
- **Output encoding:** [31](#check-where-a-value-will-be-read)

### P

- **Parameterized queries:** [30](#keep-data-out-of-query-structure)
- **Password hashing:** [18](#upgrade-stored-passwords-while-people-can-still-sign-in)
- **Password reset:** [15](#recover-an-account-without-leaving-a-way-back)
- **Permission revocation:** [24](#recheck-access-when-a-queued-job-runs), [84](#test-a-permission-change-in-flight)
- **Presigned URLs:** [27](#choose-who-serves-a-private-file)
- **Prompt injection:** [72](#decide-what-the-model-can-see)

### R

- **Rate limits:** [36](#limit-the-work-each-request-creates)
- **Reconciliation:** [74](#recover-a-missing-result)
- **Recovery point objective:** [46](#prove-a-backup-can-serve-a-customer)
- **Recovery time objective:** [46](#prove-a-backup-can-serve-a-customer)
- **Regression tests:** [84](#test-a-permission-change-in-flight)
- **Release decisions:** [89](#b-make-a-release-decision)
- **Resource consumption:** [36](#limit-the-work-each-request-creates)
- **Restore testing:** [46](#prove-a-backup-can-serve-a-customer)
- **Retrieval:** [72](#decide-what-the-model-can-see)
- **Revocation during transfer:** [24](#recheck-access-when-a-queued-job-runs)
- **Risk assessment:** [3](#decide-which-failure-to-fix-first)

### S

- **Security requirements:** [2](#write-down-what-must-stay-true)
- **Server fingerprints:** [54](#case-study--a-github-key-appears-in-public)
- **Service identities:** [24](#recheck-access-when-a-queued-job-runs)
- **Session cookies:** [14](#protect-the-session-after-sign-in)
- **Session generations:** [18](#upgrade-stored-passwords-while-people-can-still-sign-in)
- **Session tokens:** [36](#protect-the-action-behind-the-button)
- **Simulation mode:** [69](#case-study--an-outage-at-cloudflare)
- **Spreadsheet formulas:** [31](#check-where-a-value-will-be-read)
- **SQL injection:** [30](#keep-data-out-of-query-structure)
- **SSH host keys:** [54](#case-study--a-github-key-appears-in-public)

### T

- **Temporary credentials:** [51](#split-the-worker-from-the-download-service)
- **Threat modeling:** [7](#follow-a-request-across-boundaries)
- **Timeouts:** [74](#recover-a-missing-result)
- **Tool authorization:** [73](#approve-the-exact-export)
- **Tool calls:** [85](#score-the-actions-an-agent-takes)
- **Transitive dependencies:** [57](#trace-a-dependency-into-production)
- **Transport Layer Security:** [44](#find-the-copies-a-download-leaves-behind)
- **Trust boundaries:** [7](#follow-a-request-across-boundaries)

### W

- **WebAuthn:** [14](#protect-the-session-after-sign-in)
- **Webhook delivery:** [40](#accept-a-payment-notification-only-once)
- **Worker permissions:** [51](#split-the-worker-from-the-download-service)
- **Workflow permissions:** [65](#keep-release-credentials-out-of-tests)
- **Workload identity:** [51](#split-the-worker-from-the-download-service)
- **Workspace isolation:** [22](#check-the-specific-file-being-requested)

## Changelog

Changes since Software Security v1.0.0 (December 10, 2026).

#### Correction or clarification

The introduction uses an expiring S3 download to show when the service checks a signed link. It now cites the GitHub and Cloudflare incident reports where it introduces each case.

Readers can check the examples against their sources and design the permission test themselves in Chapter 1.

[NIST · SP 800-63B-4, Authenticators](https://pages.nist.gov/800-63-4/sp800-63b/authenticators/)

[Amazon Web Services · Download and upload objects with presigned URLs](https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html)

[GitHub · We updated our RSA SSH host key](https://github.blog/news-insights/company-news/we-updated-our-rsa-ssh-host-key/)

[Cloudflare · Details of the Cloudflare outage on July 2, 2019](https://blog.cloudflare.com/details-of-the-cloudflare-outage-on-july-2-2019/)
