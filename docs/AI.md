# AI features

Four features that save time. Each one gives advice, and a person always decides.

| Feature | Helps | Method | Where it runs |
|---|---|---|---|
| Arrival time | Dispatcher, customer | Machine learning (ridge regression) | Server |
| Failure warning | Dispatcher | Machine learning (logistic regression) | Server |
| Best order of stops | Driver | Route optimisation, not machine learning | Phone, offline |
| Fill in the form from a message | Dispatcher | Generative AI (Claude API) | Server and Anthropic |

| Failure warning | Arrival time | Reading a message |
|---|---|---|
| <img src="screenshots/risk-warning.png" width="220" alt="Failure warning"> | <img src="screenshots/arrival-time.png" width="220" alt="Arrival time"> | <img src="screenshots/read-message.png" width="220" alt="Form filled from a message"> |

## Switch them on

```bash
cd backend
pip install -r requirements.txt
python manage.py migrate
python manage.py train_models
```

`train_models` learns from finished deliveries. Run it once a week on a server, for example with cron. Best order needs no setup.

Reading messages needs an API key from the [Claude Console](https://platform.claude.com/), which charges for use. Set it on the **server** only, never in the mobile app or in Git:

```bash
export ANTHROPIC_API_KEY=your-key      # Windows Command Prompt: set ANTHROPIC_API_KEY=your-key
```

Without a key the box is simply not shown. `AI_MODEL` chooses the model (default `claude-haiku-5-5`).

## Arrival time

Predicts the minutes until a parcel arrives. The dispatcher sees it on the delivery, the customer on the tracking page.

- **Looks at:** straight-line distance, rush hour, two-wheeler or not, Saturday
- **Learns from:** the time between "Set off" and "Delivered"
- **Needs:** 100 finished deliveries with a place on the map

Nothing is shown when a guess would mislead: the last position is over 10 minutes old, the driver has several parcels on the way, or the distance is far beyond anything seen before.

## Failure warning

Warns the dispatcher to call first, and says why.

- **Looks at:** earlier results for the same phone number, cash to collect, whether there is a pin
- **Never looks at:** the customer's name, their area, or who the driver is
- **Needs:** 200 finished deliveries, 25 of them failed

It only shows a warning. It never blocks or delays a delivery.

## How the models are checked

1. Deliveries are sorted by date. The model learns from the older 80% and is tested on the newest 20%.
2. It is compared with a simple guess: the usual time or pace, or the usual failure rate.
3. **If it does not beat the simple guess, it is not used**, and any older model is removed.
4. If it does, it is trained again on everything and saved.

Each company has its own models, learned only from its own data. They are stored as plain numbers in the database, so there are no pickle files. Training is written in plain Python (`linear.py`) and gives the same answers as scikit-learn. It needs no compiled files, which some Windows security settings block.

### Results on the demo data

| Model | Tested on | Result | Simple guess |
|---|---|---|---|
| Arrival time | 192 deliveries | 2.4 min average error | 3.9 min |
| Failure warning | 222 deliveries | 0.74 AUC, 0.308 log loss | 0.5 AUC, 0.355 log loss |

In the failure test, 22 deliveries got a warning. 10 of them really failed, out of 25 failures. The demo data depends on the day it is made, so your figures can differ a little.

**The demo data is invented**, with patterns put there on purpose. These numbers show that the method works, not how well it will do for a real business. Run `train_models` on real deliveries to find out. `GET /api/ai/` shows the current figures.

## Best order of stops

The driver taps **Best order** in **Today**. It goes to the nearest stop each time, then reverses stretches and moves single stops while that shortens the route.

- Works without internet.
- Parcels already on the way stay first. Stops without a pin go last.
- Distances are straight lines, so rivers and one-way roads are not considered.
- In the automated test with 6 random stops, routes are within 2% of the true shortest.

## Fill in the form from a message

The dispatcher pastes a message in English, Nepali or Nepali in Latin letters and taps **Fill in the form**.

- The answer only fills in the form. Nothing is saved until the dispatcher checks it and taps **Save**.
- The model may only return five fields, and the server cleans each one. A phone number that does not look valid is left empty.
- Instructions hidden in a customer's message cannot create or change a delivery.
- Customer text is not written to the logs.

**Privacy:** the message, with the customer's name, phone and address, is sent to Anthropic. The app says so next to the box. Mention it in your own privacy policy.

The automated tests use a stand-in for the AI service. Try real messages with your own key before relying on it.

## The code

| File | What |
|---|---|
| `backend/core/ml.py` | Features, training, checks and predictions |
| `backend/core/linear.py` | The two models, trained in plain Python |
| `backend/core/ai.py` | Reading a message |
| `backend/core/management/commands/train_models.py` | The training command |
| `mobile/src/lib/route.ts` | Best order of stops |
| `backend/core/tests/test_ai.py`, `mobile/src/lib/route.test.ts` | Tests |
