# Use cases

What people do with Chalak, step by step. To run it first, see [Developer setup](DEVELOPER_SETUP.md).

## Who it is for

| Business | How it helps |
|---|---|
| Courier company | Assign parcels, follow riders, count the cash collected |
| Online shop with its own riders | Customers get a tracking link instead of calling to ask |
| Wholesaler or distributor | See which shop deliveries are done and which failed |
| Water, gas or grocery delivery | Give the day's stops to drivers and see the distance driven |

## The people

| Person | Uses | Can do |
|---|---|---|
| **Dispatcher** | App or browser | Everything in their own company |
| **Driver** | Phone app | Their own deliveries, duty and trips |
| **Customer** | A link in any browser | Follow one delivery |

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
| 22 | Settle cash | Dispatcher, driver |
| 23 | Add many deliveries at once | Dispatcher |
| 24 | Rate a delivery | Customer |
| 25 | Reset a forgotten password | Dispatcher, driver |
| 26 | Run the whole system | Administrator |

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
2. Enter the company name, your name, phone number and a password.
3. Tap **Create company**.

**Result:** you are signed in as the first dispatcher, on an empty map.

**If something is wrong**
- A phone number that is already used is refused.
- A password must have at least 8 characters and cannot be only numbers or a common password.

## 2. Add drivers and vehicles

**Goal:** prepare the team before the first delivery.

1. Open **Team** and tap **Add driver**.
2. Enter the name, phone number and a first password. Save.
3. Tell the driver their phone number and password.
4. Tap **Add vehicle**, enter the number plate and choose the type. Save.

**Result:** the driver can sign in and choose the vehicle.

**If something is wrong:** the same number plate cannot be added twice in one company.

## 3. Create a delivery

**Goal:** record what must go where.

1. Open **Deliveries** and tap **New delivery**.
2. Enter the customer's name, phone and address.
3. Optional: tap the map to place a pin, enter the cash to collect, and add a note for the driver.
4. Choose a driver, or leave **Choose later**.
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

1. Open **Map**. Yellow dots are drivers on duty and squares are deliveries.
2. Tap a driver to see only their stops, the distance of this trip and a **Call** button.
3. Tap **Show all** to return.

**Result:** the dots move by themselves as positions arrive.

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

1. In **Today**, tap a delivery.
2. Tap **Set off**. From now on the customer's link shows the driver.
3. Tap **Directions** to open the route in Google Maps, or **Call customer**.
4. At the door, tap **Mark delivered**. Add who took it and a photo if you like, then tap **Delivered**. If there is cash to collect, the button shows the amount.

**Result:** the dispatcher is notified, the cash is added to the report, and the customer's page says "Delivered".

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

1. The dispatcher opens the delivery and taps **Send tracking link to customer**.
2. The customer opens the link. No app or account is needed.
3. While the parcel is on the way, the page shows the driver's name and position.

**Result:** the page updates every few seconds until the parcel is delivered.

**Privacy:** the page never shows phone numbers or the cash amount. The driver's position shows only while this parcel is on the way.

## 11. Cancel a delivery

**Goal:** stop a delivery that is no longer needed.

1. Open the delivery and tap **Cancel delivery**.
2. Confirm.

**Result:** it moves to the closed list, and the driver, if there is one, is notified. A delivered parcel cannot be cancelled.

## 12. Check results and export them

**Goal:** know how the week went and check the cash.

1. Open **Reports** and choose the last 7, 14 or 30 days.
2. Read the totals, the chart for each day and the figures for each driver.
3. Tap **Export as spreadsheet** to get a CSV file for Excel or Google Sheets.

**Result:** delivered, failed, cash collected, distance and time on duty, in total or for each driver.

**Example:** at the end of the day, compare Ramesh's "cash collected" with the money he hands in.

## 13. Review a trip

**Goal:** see which route was driven.

1. Dispatcher: open **Team** and scroll to **Trips**. Driver: open **My trips**.
2. Tap a trip.

**Result:** the route on the map with start, end, times, vehicle and distance.

## 14. Read notifications

1. Tap the bell. A red dot means there is something new.
2. Tap a notification to open the delivery.

| Who | Is told when |
|---|---|
| Driver | A delivery is assigned, moved to someone else, or cancelled |
| Dispatcher | A delivery is delivered or failed, or a driver sent identity documents |
| Both | A new message or a missed call |

While the app is open, news appears at once as a card with a sound. In a browser, switch on **Show notifications in this browser** in Settings to see it from other tabs.

## 15. Change language

1. Tap the gear, then **English** or **नेपाली**.

For day or night colours, tap the sun or moon at the top, or choose in Settings.

**Result:** the whole app, its numbers and future notifications change at once. The sign-in screen and the customer's page have their own language button.

## 16. Remove a driver's access

**Goal:** a driver leaves the company or loses their phone.

1. Open **Team** and tap the driver.
2. Left the company: switch off **Can sign in and work**. Lost phone: enter a **New password**.
3. Save.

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

## 22. Settle cash

**Goal:** know who holds how much, and never argue about it.

1. The driver sees **Cash you hold** in **Today**.
2. The dispatcher opens **Team > Record cash**, taps **Receive cash**, checks the amount and saves.

**Result:** the driver's amount goes down, and the handover is in the history. More than the driver holds is refused.

## 23. Add many deliveries at once

1. Save a spreadsheet as CSV with the columns name, phone and address. Cash, notes, date and urgent are optional.
2. Open **Deliveries > Import a list** and choose the file.
3. Check the number and tap **Add**.

**If something is wrong:** the app lists the rows to fix. Nothing is added until every row is right.

## 24. Rate a delivery

After delivery, the tracking link asks for one to five stars and a comment. The dispatcher sees them on the delivery, and the average on **Overview**.

## 25. Reset a forgotten password

1. Tap **Forgot password?** and enter the phone number.
2. **Driver:** the office gets a notice. The dispatcher opens **Team**, the driver, **Make a code for this driver**, and tells the driver the code.
3. **Anyone with an authenticator app** (set up once in Settings): type the code from that app.
4. Type the code and a new password.

No SMS service is needed. If one is set up on the server, the code comes by SMS instead. A dispatcher without an authenticator app gets a new password from the administrator in the control panel, so dispatchers should set one up on the first day.

## 26. Run the whole system

The administrator signs in at `/admin/` and sees every company: people, deliveries, trips, cash and notifications, with search, filters and CSV export. Give this access only to people who run the service.

## 27. Send a message

| Conversation | Who is in it |
|---|---|
| Driver and office | That driver and every dispatcher, so anyone on shift can help |
| Two people | Two drivers, or two dispatchers. Private: nobody else can read it, not even in the control panel |
| Everyone | All staff of the company |

1. Open **Messages** and choose a person or **Everyone**.
2. Write, or tap the paper clip for a photo, a video (up to a minute when recorded) or any file. Words already written go along with a photo or video.
3. Tap a photo or video to open it large, and a file to download it.

| Sign | Meaning |
|---|---|
| Clock | On its way |
| One tick | The server has it |
| Two ticks | It has arrived on the other phone |
| Two coloured ticks | It was read |

A message that could not be sent stays in the list. Tap it to try again. The conversation for everyone shows no delivered or read ticks.

## 28. Call over the internet

1. Open a conversation and tap the phone or camera.
2. The other side rings for 45 seconds. If a driver calls the office, every dispatcher rings and the first to answer gets the call.
3. During the call: microphone, camera, switch camera, end.

**Result:** a voice or video call without phone charges. It goes straight between the two and is never recorded. The picture is up to HD and gets smaller by itself on a weak network; the voice goes first. After a short loss of connection the call goes on by itself. Missed calls appear in the notifications.

## 29. Verify who is driving

1. **Driver:** Settings, **Identity check**. Take photos of the face, the driving licence and citizenship or national ID, enter the licence's last day, and send.
2. **Dispatcher:** open **Team** and tap the state next to the driver. Compare the photos, then accept or send back with a reason.
3. To make this a rule, switch on **Drivers must be verified to start duty** in Settings.

**Result:** the driver is told at once. A new photo needs a new check. The check is made by a person: Chalak does not ask any government register. Delete the photos when you no longer need them; the result is kept.

---

## Try it: ten-minute demo

Sign in as dispatcher `9800000000` in a browser and as driver `9800000001` on a phone. The password is `demo-chalak-1`.

1. **Dispatcher:** create a delivery for **Ramesh Tharu** with Rs 500 to collect.
2. **Driver:** choose a vehicle and tap **Start duty**. The dot appears on the dispatcher's map.
3. **Driver:** open the delivery and tap **Set off**.
4. **Dispatcher:** open the delivery's tracking link to see what the customer sees.
5. **Driver:** turn on flight mode, tap **Mark delivered** and **Delivered**. The update waits on the phone.
6. **Driver:** turn flight mode off. The dispatcher sees "Delivered" and gets a notification.
7. **Dispatcher:** open **Reports**. Rs 500 has been added.
8. **Driver:** send a message, then call the office.
9. Switch the language to **नेपाली**.

## Not included yet

- Online payment
- Routes and arrival times based on real roads or live traffic
- Customers booking a delivery themselves
