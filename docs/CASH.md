# Cash: from the door to the office

Many customers pay at the door, so drivers carry money that belongs to the company. This page explains how Chalak keeps track of it, and which gaps it closes.

| At the door | Give it to the office | Office counts | What remains |
|---|---|---|---|
| <img src="screenshots/cash-at-the-door.png" width="190" alt="Cash received at the door"> | <img src="screenshots/cash-give.png" width="190" alt="Driver declares cash"> | <img src="screenshots/cash-office.png" width="190" alt="Office confirms"> | <img src="screenshots/cash-driver.png" width="190" alt="Driver sees what remains"> |

## An example

| Step | Who | To give | Given | Remaining |
|---|---|---|---|---|
| Hari Traders should pay Rs 20,500 and pays Rs 20,000. Sita writes 20,000 and the reason, "500 discount agreed by phone" | Sita | 20,000 | 0 | **20,000** |
| Sita taps **Give cash to the office** and types 15,000 | Sita | 20,000 | 0 | **20,000** (15,000 waits) |
| The dispatcher counts the notes and taps **Received Rs 15,000** | Office | 20,000 | 15,000 | **5,000** |
| Sita gives the last 5,000 and the office confirms | Both | 20,000 | 20,000 | **0** |

## The three numbers

| Number | Meaning |
|---|---|
| **To give** | What the driver has collected since they last owed nothing |
| **Given** | What the office has confirmed in that time |
| **Remaining** | What the driver still holds |

Money the driver has declared but the office has not counted yet is shown separately. It still belongs to the driver's balance.

## Step by step

**Driver, at the door**

1. Tap **Mark delivered**. The amount is already filled in.
2. If the customer paid another amount, change it and write why. The office is told at once.
3. Tap **Delivered**. The amount goes into the driver's cash. This also works without internet, and is sent later.

**Driver, at the office**

1. In **Today**, tap the cash card, then **Give cash to the office**.
2. Type the amount, or tap **All of it**. The app shows what will remain.
3. Tap **I gave this cash**. Until the office answers, **Withdraw** takes it back.

**Dispatcher**

1. Open **Cash** from the overview or from **Team > Record cash**.
2. Under **Count and confirm**, count the notes, then choose:

| Button | When | What happens |
|---|---|---|
| **Received** | The amount is right | The driver's balance goes down |
| **Counted another amount** | It is more or less | The counted amount is used. The driver sees both numbers |
| **Not received** | There was no money | Nothing changes. A reason is required |

3. If a driver hands over cash without declaring it, use **Receive cash** under the driver's name.
4. A mistake is put right with **Take back** and a reason, and then entered again.

**If they do not agree**

The driver taps **This is not right** and writes why. It stays on the office's cash screen until a dispatcher answers with **Answer the objection** or **Take back**.

## Life of a handover

```mermaid
stateDiagram-v2
    [*] --> Waiting: driver declares it
    [*] --> Received: office records it directly
    Waiting --> Received: office confirms what it counted
    Waiting --> NotReceived: office says no, with a reason
    Waiting --> Withdrawn: driver withdraws it
    Received --> Received: driver objects, office answers
    Received --> TakenBack: office takes it back, with a reason
    NotReceived --> [*]
    Withdrawn --> [*]
    TakenBack --> [*]
```

## The gaps, and how they are closed

| What could go wrong | What prevents it |
|---|---|
| A driver says they gave money they did not | Only the office can confirm. Until then it stays in the driver's balance |
| The office receives money and denies it | The driver declares it first. The office has to answer, and "not received" needs a reason that the driver sees |
| The office writes a smaller amount | The driver sees both numbers at once and can object |
| Someone changes an old record | Lines are never changed or deleted, not in the app and not in the control panel. A correction is a new line with a name, a time and a reason |
| A driver keeps part of the customer's money | The customer's page shows the amount that was written down, and asks them to tell the company if it is wrong |
| A delivery's price is changed after it was paid | A closed delivery cannot be edited. The cash book holds the amount that was really paid |
| A driver gives more than they hold, or the same money twice | Refused by the server. Declared money cannot be declared again |
| A tap is sent twice on a bad connection | Each handover has its own id, so the second one is recognised |
| Two dispatchers answer at the same moment | One change at a time for each driver. The second is told that it was already answered |
| A parcel is counted twice | The database allows one collection for each delivery |
| A driver leaves while holding cash | They stay in the list until nothing remains |

**What no app can do:** know about cash that was never written down. If a customer pays and the driver types a smaller amount, only the customer can tell. That is why the amount is on their tracking page. Count the money each day, and call a customer now and then.

## The cash book

Every line shows what happened, who did it, when, and how much was left after it. The driver sees their own book and the office sees everyone's.

<img src="screenshots/cash-book.png" width="240" alt="Cash book of one driver">

| Line | Changes the balance by |
|---|---|
| Collected from a customer | plus the amount paid |
| Given to a dispatcher | minus the amount counted |
| Corrected | plus the amount that was taken back |

The administrator sees all lines under **Cash ledger** in the control panel, read only. The spreadsheet from **Reports** has the amount due, the amount received and the reason for each delivery.

## For developers

| Where | What |
|---|---|
| `backend/core/cash.py` | All rules, balances and endpoints |
| `CashEntry`, `CashHandover` in `backend/core/models.py` | The ledger, and the handovers |
| `mobile/src/app/cash.tsx`, `cash-book.tsx` | Screens |
| `mobile/src/components/Cash.tsx` | The bar, the form and the handover card |
| `backend/core/tests/test_features.py` | Tests |

- A balance is always the sum of the driver's lines. It is not stored anywhere else.
- Every change locks the driver's row first (`SELECT ... FOR UPDATE` on PostgreSQL).
- The endpoints are in [API](API.md#cash).
