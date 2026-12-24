# Use cases

What people do with Chalak, step by step, with the names of the buttons as they appear in the app. To run it first, see [Developer setup](DEVELOPER_SETUP.md).

Short on time? Go to the [ten-minute demo](#try-it-ten-minute-demo).

## Who it is for

| Business | How it helps |
|---|---|
| Courier company | Assign parcels, follow riders, account for every rupee |
| Online shop with its own riders | Customers get a tracking link instead of calling to ask |
| Wholesaler or distributor | See which shop deliveries are done and which failed |
| Water, gas or grocery delivery | Give the day's stops to drivers and see the distance driven |

## The people

| Person | Uses | Can do |
|---|---|---|
| **Dispatcher** (the office) | App or browser | Everything in their own company |
| **Driver** | Phone app | Their own deliveries, duty and trips |
| **Customer** | A link in any browser | Follow one delivery |
| **Administrator** | Control panel at `/admin/` | Look after the whole system |

## Overview

| # | Use case | Person |
|---|---|---|
| 1 | Set up a company | Dispatcher |
| 2 | Add drivers and vehicles | Dispatcher |
| 3 | Create a delivery | Dispatcher |
| 4 | Give a delivery to a driver, or change the driver | Dispatcher |
| 5 | Watch drivers on the live map | Dispatcher |
| 6 | Start and end duty | Driver |
| 7 | Complete a delivery | Driver |
| 8 | Report a failed delivery | Driver |
| 9 | Work without internet | Driver |
| 10 | Follow a parcel | Customer |
| 11 | Cancel a delivery | Dispatcher |
| 12 | Check results and export them | Dispatcher |
| 13 | Review a trip | Dispatcher, driver |
| 14 | Read notifications | Dispatcher, driver |
| 15 | Change language | Dispatcher, driver, customer |
| 16 | Remove a driver's access | Dispatcher |
| 17 | Create a delivery from a message | Dispatcher |
| 18 | Avoid a wasted trip | Dispatcher |
| 19 | Know when a parcel arrives | Dispatcher, customer |
| 20 | Drive the shortest order | Driver |
| 21 | Prove a delivery with a photo | Driver |
| 22 | Hand over cash | Dispatcher, driver |
| 23 | Add many deliveries at once | Dispatcher |
| 24 | Rate a delivery | Customer |
| 25 | Reset a forgotten password | Dispatcher, driver |
| 26 | Run the whole system | Administrator |
| 27 | Send a message | Dispatcher, driver |
| 28 | Call one person or everyone | Dispatcher, driver |
| 29 | Verify who is driving | Dispatcher, driver |
| 30 | Set up your profile | Dispatcher, driver |
| 31 | React to a message or photo | Dispatcher, driver |
| 32 | See where you are | Dispatcher, driver |
| 33 | Sign in | Dispatcher, driver |
| 34 | Check a delivery that does not fit | Dispatcher, customer |
| 35 | Finish with the customer's code | Driver, customer |

## Life of a delivery

```mermaid
stateDiagram-v2
    [*] --> NoDriver: created
    [*] --> Assigned: created with a driver
    NoDriver --> Assigned: dispatcher chooses a driver
    Assigned --> NoDriver: driver taken off
    Assigned --> OnTheWay: driver sets off
    OnTheWay --> Delivered
    OnTheWay --> Failed
    Assigned --> Failed
    Failed --> Assigned: tried again
    NoDriver --> Cancelled
    Assigned --> Cancelled
    OnTheWay --> Cancelled
    Failed --> Cancelled
    Delivered --> [*]
    Cancelled --> [*]
```

---

## 1. Set up a company

**Goal:** start using Chalak for a new business.

1. On the sign-in screen, tap **Set up a new company**.
2. Enter the company name, your name, email address, phone number and a password.
3. Tap **Send code**, and type the 6 digits from the email. Look in spam too.
4. Tap **Create company**.

**Result:** you are signed in as the first dispatcher, on an empty map.

**If something is wrong**
- A phone number that is already used is refused.
- A code works for ten minutes, with five tries. **Send again** makes a new one.
- A server without email set up asks for no code.
- A password must have at least 8 characters and cannot be only numbers or a common password.

## 2. Add drivers and vehicles

**Goal:** prepare the team before the first delivery.

1. Open **Team** and tap **Invite by email**. Type the driver's name and email address, and send.
2. The driver opens the link in the email, enters a phone number and chooses a password. Nobody in the office knows it.
3. The driver sends the papers for the identity check, and the office confirms them (use case 29).
4. Tap **Add vehicle**, enter the number plate and choose the type: bicycle, scooter, motorbike, car, auto rickshaw, van, pickup or truck. The map shows this type. Save.

**Result:** the driver can sign in and choose the vehicle.

**If something is wrong:** the same number plate cannot be added twice in one company.

The list under **Team** shows who has not joined yet. Send the email again or withdraw it there. A link works once, for 72 hours.

**On a server without email:** tap **Add driver** and enter the name, phone number, email address and a first password.

## 3. Create a delivery

**Goal:** record what must go where.

<img src="screenshots/choose-driver.png" width="220" alt="Choosing a driver by photo and name">

1. Open **Deliveries** and tap **New delivery**.
2. Enter the customer's name, phone and address. For an earlier customer, tap the suggestion and the rest is filled in.
3. Optional: search for the place or tap the map to put a pin, enter the cash to collect, choose the day, mark it urgent, and add a note for the driver.
4. Choose a driver. You see each driver's photo, name, and whether they are on duty and in which vehicle. Or leave **Choose later**.
5. Save.

**Result:** the delivery is in the open list. If you chose a driver, they are notified.

**Example:** Anita ordered rice worth Rs 1,250, to be paid at the door. The dispatcher enters Rs 1,250 as cash to collect and the note "Blue gate, second floor".

## 4. Give a delivery to a driver, or change the driver

**Goal:** make sure the right driver has it.

1. Open the delivery.
2. Tap **Choose a driver** or **Change driver**.
3. Tap the driver's name.

**Result:** the new driver is notified. If there was one before, they are told it moved to someone else.

**Other choices**
- **Take off the driver** puts the delivery back to "No driver".
- A failed delivery shows **Try again with a driver**.
- Delivered and cancelled deliveries cannot be changed.

## 5. Watch drivers on the live map

**Goal:** know where everyone is without calling.

<img src="screenshots/map.jpg" width="640" alt="Live map">

1. Open **Map**. Each driver on duty is shown by the sign of their vehicle, with their photo, name and an arrow in the direction they drive. Black pins are deliveries. The blue dot is you.
2. Tap a driver to see only their stops, the place they are at, the distance of this trip and a **Call** button.
3. Tap **Show all** to return.

| Button on the map | What it does |
|---|---|
| Plus, minus | Zoom |
| Circle | Show everything |
| Arrow | Show where I am |
| Mountain | All of Nepal |
| Cube | 3D view with hills and buildings |

To find a place, type it in the search box, in English or Nepali.

**Result:** the vehicles move by themselves as positions arrive.

**If something is wrong**
- "Seen 14:20" means no new position arrived in the last two minutes. The driver may have no signal.
- If the dispatcher's own connection drops, the app says so and reconnects by itself.

## 6. Start and end duty

**Goal:** share the position during work, and only then.

1. Open **Today** and choose a vehicle.
2. Tap **Start duty** and allow location.
3. Work. The screen shows the time and distance.
4. Tap **End duty** and confirm.

**Result:** the driver appears on the dispatcher's map at the start and disappears at the end. The trip is saved.

**If something is wrong**
- Without location permission, duty does not start and the app explains how to allow it.
- If the phone's battery dies, the unfinished trip is closed at its last known position when the driver starts the next one.

## 7. Complete a delivery

**Goal:** deliver, collect the cash and record it.

<img src="screenshots/cash-at-the-door.png" width="220" alt="Finishing a delivery with the cash received">

1. In **Today**, tap a delivery.
2. Tap **Set off**. From now on the customer's link shows the driver.
3. Tap **Directions** to open the route in Google Maps, or **Call customer**.
4. At the door, tap **Mark delivered**.
5. If there is cash to collect, check the amount. If the customer paid another amount, change it and write why.
6. Add who took the parcel and a photo if you like, then tap **Delivered**.

**Result:** the dispatcher is notified, the cash is in the driver's cash book, and the customer's page says "Delivered" with the amount paid. If the amount was different, the office is told, with the reason.

## 8. Report a failed delivery

**Goal:** record why it did not work, so someone can act.

1. Open the delivery and tap **Could not deliver**.
2. Choose the reason: customer not there, no answer on phone, wrong address, customer refused it, or other.

**Result:** the dispatcher is notified with the reason and can try again with any driver. A reason is always required.

## 9. Work without internet

**Goal:** never lose work in an area without signal.

1. The driver signs in and opens the list while online.
2. The signal disappears. The list still opens, and **Set off**, **Delivered** and **Could not deliver** still work.
3. The app shows how many updates are waiting on the phone.
4. The signal returns and everything is sent in the original order, with the original times.

**Result:** the dispatcher sees what happened and when it really happened.

**If something is wrong**
- The dispatcher cancelled the delivery, or gave it to another driver, in the meantime: the driver's update is not used and the app tells them.
- The connection breaks while sending: the phone sends again, and the server ignores what it already has.
- The app is closed: the updates stay on the phone until next time.

## 10. Follow a parcel

**Goal:** answer "where is my order?" without a phone call.

<img src="screenshots/track.png" width="260" alt="Customer's page with arrival time, amount and driver">

1. The dispatcher opens the delivery and taps **Send tracking link to customer**.
2. The customer opens the link. No app or account is needed.
3. While the parcel is on the way, the page shows the driver's name, photo, vehicle and position, and about when it arrives.
4. If there is cash to pay, it shows the amount to have ready.

**Result:** the page updates every ten seconds until the parcel is delivered, in English or Nepali.

**Privacy:** the page shows the driver's name, photo and position only while this parcel is on the way. It never shows the driver's phone number, other customers or other deliveries.

**Why it shows the amount:** before delivery the customer sees what to have ready. Afterwards they see what the driver wrote down, and are asked to tell the company if it is wrong.

## 11. Cancel a delivery

**Goal:** stop a delivery that is no longer needed.

1. Open the delivery and tap **Cancel delivery**.
2. Confirm.

**Result:** it moves to the closed list, and the driver, if there is one, is notified. A delivered parcel cannot be cancelled.

## 12. Check results and export them

**Goal:** know how the week went and check the cash.

1. Open **Reports** and choose the last 7, 14 or 30 days.
2. Read the totals, the chart for each day and the figures for each driver.
3. Tap **Export as spreadsheet** to get a CSV file for Excel or Google Sheets. For each delivery it has the cash due, the cash received and the reason if they differ.

**Result:** delivered, failed, cash collected, distance and time on duty, in total or for each driver.

What each driver still has to give is under **Cash**, see [Hand over cash](#22-hand-over-cash).

## 13. Review a trip

**Goal:** see which route was driven.

1. Dispatcher: open **Team** and scroll to **Trips**. Driver: open **My trips**.
2. Tap a trip.

**Result:** the route on the map with start, end, times, vehicle and distance.

## 14. Read notifications

1. Tap the bell. The number shows how many are new.
2. Tap a notification to open what it is about.
3. The buttons at the top show one kind: **Look closely**, **Deliveries**, **On the road**, **Cash** or **People**.
4. Swipe a card to the left to delete it, or use the bin on a computer.
5. The sliders sign opens **What may ring**. What is switched off still comes into the list, without a sound or a pop-up.

**Change the sounds:** tap the gear and scroll to **Sounds**, or use the sliders sign. Calls, messages and notifications each have their own tune. A tap plays it and keeps it, for this device only. On a phone, **Vibrate** switches the shaking on or off for each of them.


| Who | Is told when |
|---|---|
| Driver | A delivery is assigned, moved to someone else, or cancelled |
| Driver | Cash was received, counted differently, not received, or taken back, and what is still to give |
| Driver | The identity check was accepted or sent back |
| Dispatcher | A delivery is delivered or failed, or a customer paid another amount |
| Dispatcher | A driver declared cash, or objects to what was counted |
| Dispatcher | A driver sent identity documents, or forgot the password |
| Both | A call was missed |

New messages and reactions pop up on the screen and are counted in **Messages**.

| Where the app is | What you see |
|---|---|
| Open | A card at the top with sound. Reply to a message right there, or swipe it away. Also during a call |
| In the background, on Android | A notification with **Reply**, or **Answer** and **Decline**, while Android keeps the app alive |
| Fully closed | Only with your own app build and Firebase, see [Deploy](DEPLOY.md) |
| Computer, Chalak out of sight or closed | After clicking the bell and **Turn on**: a notification with photo and buttons, while the browser runs |

## 15. Change language

1. Tap the gear, then **English** or **नेपाली**.

<img src="screenshots/map-night.jpg" width="480" alt="Map at night">

For day or night colours, tap the sun or moon at the top, or choose in Settings.

<img src="screenshots/reports-nepali.png" width="220" alt="Reports in Nepali">

**Result:** the whole app, its numbers and future notifications change at once. The sign-in screen and the customer's page have their own language button.

## 16. Remove a driver's access

**Goal:** a driver leaves the company or loses their phone.

1. Open **Team** and tap the driver.
2. Left the company: switch off **Can sign in and work**. Save.
3. Lost phone: the driver signs in on another phone, which ends the old one, and then changes the password in **Settings**.

**Result:** the old phone can no longer use the account. Past trips and deliveries stay in the reports. Give any open deliveries to another driver.

## 17. Create a delivery from a message

**Goal:** stop retyping what customers send on Messenger, Viber or SMS.

1. Open **New delivery** and paste the message.
2. Tap **Fill in the form**.
3. Check every field, add the pin and driver, and save.

**Result:** the name, phone, address, cash and notes are filled in, as far as the message has them.

**Needs:** an API key on the server. Without one the box is not shown.

## 18. Avoid a wasted trip

**Goal:** call the customers who are most likely to miss the delivery.

1. Open a delivery that has not left yet.
2. If you see **Call the customer before sending this**, read the reason and call.

**Example:** two earlier deliveries to this number failed. One call shows the customer is only home after 5.

## 19. Know when a parcel arrives

1. The driver taps **Set off**.
2. The dispatcher's delivery screen and the customer's page show "about 11 min".

**Result:** the time updates as the driver moves. It is hidden when it would be unreliable, such as when the position is old.

## 20. Drive the shortest order

1. In **Today**, tap **Best order**.
2. Follow the list from top to bottom. The app shows how much shorter it is.
3. Tap **Back to the usual order** to undo it.

**Result:** less distance and fuel. This works without internet. How these features work and their limits are in [AI features](AI.md).

## 21. Prove a delivery with a photo

1. On the last step of a delivery, type who took the parcel and tap **Take a photo**.
2. Tap **Delivered**.

**Result:** the dispatcher sees the name and photo. Without internet, the photo waits on the phone.

## 22. Hand over cash

**Goal:** always know who holds how much, and never argue about it.

| Driver | Office |
|---|---|
| <img src="screenshots/cash-give.png" width="220" alt="Driver gives cash"> | <img src="screenshots/cash-office.png" width="220" alt="Office confirms"> |

1. **Driver:** tap the cash card in **Today**, then **Give cash to the office**. Type the amount and tap **I gave this cash**.
2. **Dispatcher:** open **Cash**, count the notes and tap **Received**, **Counted another amount** or **Not received**.
3. Both see **To give**, **Given** and **Remaining** change at once.

**Example:** Sita collected Rs 20,000 and gives Rs 15,000. Once the office confirms, she sees: given 15,000, remaining 5,000.

**If something is wrong**
- **The driver does not agree:** tap **This is not right** and write why. The office has to answer.
- **The office made a mistake:** tap **Take back**, write why, and enter it again.
- More than the driver holds is refused.

**Result:** every step is a line in the **Cash book**, with name and time. Nobody can change or delete a line.

All rules, and the gaps they close, are in [Cash](CASH.md).

## 23. Add many deliveries at once

1. Save a spreadsheet as CSV with the columns name, phone and address. Cash, notes, date and urgent are optional.
2. Open **Deliveries > Import a list** and choose the file.
3. Check the number and tap **Add**.

**If something is wrong:** the app lists the rows to fix. Nothing is added until every row is right.

## 24. Rate a delivery

<img src="screenshots/rating.png" width="220" alt="Customer gives stars">

After delivery, the tracking link asks for one to five stars and a comment. The dispatcher sees them on the delivery, and the average on **Overview**.

## 25. Reset a forgotten password

1. Tap **Forgot password?** and enter your phone number or email.
2. A code comes by email, to the address that was confirmed.
3. **Anyone with an authenticator app** (set up once in Settings): type the code from that app.
4. Type the code and a new password.

**On a server without email:** a driver's office gets a notice and makes a code under **Team**, or the code comes by SMS if that is set up. A dispatcher then needs an authenticator app, or a new password from the administrator.

## 26. Run the whole system

<img src="screenshots/admin-deliveries.png" width="640" alt="Deliveries in the control panel">

The administrator signs in at `/admin/` and sees every company: people, vehicles, deliveries, trips, calls, cash and notifications, with search, filters and CSV export. The cash ledger can only be read. Give this access only to people who run the service.

## 27. Send a message

| Conversation | Who is in it |
|---|---|
| Driver and office | That driver and every dispatcher, so anyone on shift can help |
| Two people | Two drivers, or two dispatchers. Private: nobody else can read it, not even in the control panel |
| Everyone | All staff of the company |

While someone writes, the others see their photo with a typing bubble.

1. Open **Messages** and choose a person or **Everyone**. Colleagues are also one tap away on the home screen; a green ring means online.
2. Write, or tap the paper clip for a photo, a video (up to a minute when recorded) or any file. Words already written go along with a photo or video.
3. Tap a photo or video to open it large, and a file to download it.

| Sign | Meaning |
|---|---|
| Clock | On its way |
| One tick | The server has it |
| Two ticks | It has arrived on the other phone |
| Two coloured ticks | It was read |

A message that could not be sent stays in the list. Tap it to try again. The conversation for everyone shows no delivered or read ticks.

## 28. Call one person or everyone

<img src="screenshots/group-call.png" width="640" alt="Group call beside the dispatch board">

**One person**

1. Open a conversation or a profile and tap the phone or camera.
2. The other side rings for 45 seconds. If a driver calls the office, every dispatcher rings and the first to answer gets the call.

**Everyone**

1. Open **Everyone** and tap the phone or camera. All staff are called.
2. Whoever missed it sees **Join** in the conversation while the call goes on.
3. Up to eight people can be in. Each can leave on their own; the last one ends the call.

**During a call:** microphone, camera, switch camera, end. The button with two arrows makes the call small, so you can go on working. Messages pop up and can be answered without leaving the call.

**Result:** a voice or video call without phone charges. It goes straight between the people and is never recorded. The picture is up to HD and gets smaller by itself on a weak network; the voice goes first. After a short loss of connection the call goes on by itself. Missed calls appear in the notifications.

## 29. Verify who is driving

<img src="screenshots/identity-check.png" width="220" alt="Identity check with front and back page">

1. **Driver:** open **Settings > Identity check** and choose the ID.

| ID | Photos needed |
|---|---|
| Citizenship | Front page and back page |
| National ID card | Front and back |
| Passport | Photo page |

2. Take these, a photo of the face and the driving licence. The vehicle's bluebook is optional.
3. Enter the licence's last day and tap **Send for checking**.
4. **Dispatcher:** open **Team** and tap the state next to the driver. Compare the face with the documents, then tap **This is the right person**, or **Send back** with a reason.
5. To make this a rule, switch on **Drivers must be verified to start duty** in Settings.

**Result:** the driver is told at once, and a blue tick appears on their profile. A new photo needs a new check.

The check is made by a person: Chalak does not ask any government register. Only the driver and their office can open the photos. Delete them when you no longer need them; the result is kept.

## 30. Set up your profile

<img src="screenshots/profile.png" width="220" alt="A driver's profile">

1. Tap your own photo at the top.
2. Tap **Add photo** or **Take photo**, and write a few words about yourself.

**Result:** everyone in the company sees it at once: in messages, calls, on the map and when a driver is chosen. A customer sees a driver's photo only while that driver brings their parcel.

Tap any colleague's photo to open their profile, write or call.

## 31. React to a message or photo

<img src="screenshots/reactions.png" width="220" alt="Reactions in a conversation">

1. Tap the smile beside a message, or hold the message. For a photo, open it. For a profile photo, open the profile.
2. Choose ❤️ 😂 😮 😢 👍 or 🙏.

**Result:** everyone in the conversation sees it at once, and the sender is told. Choose another sign to change it, or the same one to take it back.

## 32. See where you are

1. On the home screen, tap **Show where I am** and allow location once. From then on it shows the name of the place, such as "Bharatpur".
2. On any map, the blue dot is you, and the arrow button takes you there.

**Privacy:** this is only for you. The office sees a driver's position only on duty.

## 33. Sign in

1. **Office:** your email address and password. The phone number does not work for the office.
2. **Driver:** email address or phone number, and password.
3. An account from before email was asked for has to confirm an address first: type it with your password, then the code from the email.

A driver is signed in on one device at a time. Signing in on another ends the first, and the office gets a notice.

## 34. Check a delivery that does not fit

1. **Overview** shows **Deliveries to check**. Or open **Deliveries > To check**.
2. Open one. It says why: far from the address, a made-up location, no location, the customer's code missing or wrong, or the customer says it never came.
3. Call the customer and the driver. A weak signal or a wrong pin can look the same as a lie.
4. Tap **I looked into it**. The mark stays in the reports.

**Customer:** after delivery, the tracking page has **I did not receive this**, for 14 days.

## 35. Finish with the customer's code

**Before:** switch on **Settings > Drivers need a code from the customer**, and send every customer the tracking link.

1. The customer sees 4 digits on the tracking page, and tells them when the parcel is handed over.
2. The driver types them under **Finish delivery** and taps **Mark delivered**.
3. No code? **The customer has no code** asks for a photo, and the office looks at the delivery.

All the rules are in [Accounts and trust](TRUST.md).

---

## Try it: ten-minute demo

Sign in as dispatcher `9800000000` in a browser and as driver `9800000001` on a phone. The password is `demo-chalak-1`.

1. **Dispatcher:** create a delivery for **Ramesh Tharu** with Rs 500 to collect.
2. **Driver:** choose a vehicle and tap **Start duty**. The dot appears on the dispatcher's map.
3. **Driver:** open the delivery and tap **Set off**.
4. **Dispatcher:** open the delivery's tracking link to see what the customer sees.
5. **Driver:** turn on flight mode, tap **Mark delivered** and **Delivered**. The update waits on the phone.
6. **Driver:** turn flight mode off. The dispatcher sees "Delivered" and gets a notification.
7. **Driver:** tap the cash card, **Give cash to the office**, type 300 and tap **I gave this cash**.
8. **Dispatcher:** open **Cash** and tap **Received Rs 300**. Both see what remains.
9. **Driver:** send a photo to **Everyone**. The dispatcher reacts with ❤️.
10. **Driver:** start a video call. The dispatcher answers in the browser.
11. Tap the moon for night colours, and switch the language to **नेपाली**.

## Not included yet

- Online payment, such as eSewa or Khalti
- Live traffic
- Customers booking a delivery themselves
