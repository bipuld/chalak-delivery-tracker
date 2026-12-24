# Who gets in, and how the office can trust a delivery

## Accounts

| Step | Rule |
|---|---|
| A company signs up | The email address is required. A 6-digit code goes to it; without the right code there is no company |
| The office signs in | With email and password. The phone number is only for contact |
| A driver joins | Only through an invitation sent by email. The driver chooses the password; the office never knows it |
| Identity | The driver sends ID, licence and a face photo. Until the office confirms them, only the identity check and the office are reachable |
| Verified | An email says so, with a button to get the app. If the papers are not accepted, it says why |
| Forgotten password | A code by email, or one from an authenticator app (Settings) |
| Older accounts | Have to confirm an email address before anything else. This begins once one code has worked on the server, so a wrong email key locks nobody out |

Codes work once, for ten minutes, with five tries. Without email set up on the server, there are no codes: the office adds drivers with a first password.

## What a driver could try

<img src="screenshots/customer-code.png" width="200" alt="The customer has a 4-digit code"> <img src="screenshots/door-code.png" width="200" alt="The driver types the code at the door"> <img src="screenshots/not-received.png" width="200" alt="The customer can say that the parcel never came"> <img src="screenshots/to-check.png" width="200" alt="The office looks at a delivery that does not fit">

| Trick | What happens |
|---|---|
| Says "delivered" from somewhere else | Closed more than 500 m from the pin: marked, with the distance |
| Uses an app that makes the location up | Android tells Chalak. The office hears at once, and deliveries of that trip are marked |
| Turns the location off | The delivery is marked |
| Keeps the parcel | The customer's page has **I did not receive this**, for 14 days. The office hears at once |
| Invents a hand-over | With **Drivers need a code from the customer** on, the customer has 4 digits. Five wrong tries end it. Without a code a photo is asked for and the delivery is marked |
| Looks the code up, or gives himself stars | The driver's app never receives the customer's link or the code |
| Lends the account to someone | One device at a time. Signing in on another ends the first, and the office hears |
| Changes the name after the check | Only the office can. New photos of papers need a new check |
| Drives on an expired licence | Duty does not start, where the company asks for verified drivers |
| Says he got less cash | A reason is required, the office hears, and the customer's page shows the amount. More in [Cash](CASH.md) |

Marked deliveries are under **Deliveries > To check**. Someone in the office looks, and presses **I looked into it**. The mark stays in the reports, so a pattern shows.

## What it cannot do

- A mark is not proof. A weak signal, a wrong pin on the map or an old phone looks the same. Call the customer and the driver first.
- People can work together: a customer can give the code away before the parcel arrives.
- Changed phones can hide a made-up location, and browsers do not report it.
- The office checks the papers by eye. Chalak does not ask any government office.

Tell drivers what is checked before they start. In many countries the law asks for it.

## For developers

`backend/core/trust.py` has the rules, `accounts.py` the one-device rule, `invites.py` codes and invitations. Tests: `test_trust.py`, `test_mail.py`, `test_locked.py`.
