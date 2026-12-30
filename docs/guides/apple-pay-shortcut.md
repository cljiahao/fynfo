# Apple Pay Shortcut setup guide

This guide sets up an iPhone Shortcut that records each Apple Pay tap in Fynfo. After a tap, Safari opens Fynfo with the expense filled in. Fynfo saves it for you, and you can undo it.

Replace `<your-fynfo-domain>` everywhere below with the address you use to open Fynfo.

## What it does and what stays private

- Every time you pay with a chosen card in Apple Pay, your iPhone builds a link to Fynfo and opens it.
- The tap details (amount, merchant, card, time) travel in the part of the link after the `#`. Browsers never send that part to a website's server, so Fynfo's server never receives it and cannot log it.
- The capture page reads the details in your browser, then removes them from the address bar straight away.
- The expense is encrypted with your vault key when it is saved, like any other expense in Fynfo.
- One exception: if a save fails (no network or a server error), the amount, merchant, card, category and time are kept as plain text in this browser's local storage so Fynfo can retry. Nothing else is kept: never your PIN or vault key. An entry is removed when it saves, when you discard it, or after 7 days. At most 20 are kept. Clear your browser's site data to wipe them at once.

## Before you start

- An iPhone. Apple Intelligence is optional: it only powers the Use Model step that suggests a category.
- A Fynfo account and your vault PIN.

## Install

Fynfo links to the Shortcut through an iCloud share link. Signed `.shortcut` files are not used: since iOS 15 an imported file is rejected unless it is signed, and an iCloud link needs no signing.

### Create the iCloud link (owner, once)

1. Build the Shortcut on your iPhone by following "Set it up" below.
2. In the Shortcuts app, touch and hold the Shortcut (or open its menu), tap Share, then Copy iCloud Link.
3. Paste the link into `CAPTURE_SHORTCUT_INSTALL_URL` in `src/features/expenses/constants.ts`. It must start with `https://www.icloud.com/shortcuts/`; anything else is ignored.
4. Deploy. The capture page then shows an "Install Shortcut" link in its setup help. While the constant is empty, no link is shown.

### Using the link

On iOS 27 a shared Shortcut carries its automation. After you install it from the iCloud link, the automation arrives switched off. Open Shortcuts, tap Automation, and turn it on.

Then check these, because they are not confirmed yet:

- Cards: open the automation and see whether the cards are still selected. If not, choose your cards again.
- Run Immediately: check that the automation is set to Run Immediately. If it asks before running, switch it to Run Immediately.

Next, open the Shortcut and replace the Fynfo address in its Text action with your own (`https://<your-fynfo-domain>`). An iCloud link cannot carry a per-user address. The manual steps below remain the fallback. If Apple removes or breaks the link, create a new one and update the constant.

## Set it up

### 1. Create the automation

1. Open the Shortcuts app on your iPhone.
2. Tap Automation, then New Automation, then Transaction.
3. Choose the cards to include (any card, or only the ones you want captured).
4. Choose Run Immediately, so it does not ask each time.

### 2. Add the Use Model action (optional)

Skip this step if your phone has no Apple Intelligence or you do not want the delay. Fynfo then uses your merchant rules, then the category of your past expenses at the same merchant, and `other` when neither applies. If you do add it, the category can be a slug or a label such as `Food & Drink`; matching ignores case. Add the Use Model action (the on-device model). Paste this prompt. Where it says `{Merchant}`, delete that word and insert the Transaction's Merchant variable instead. Set the output to text.

```text
Pick exactly one category for this card purchase. Reply with the category
word only, in lowercase, no punctuation.
Allowed: bills, charity, electronics, entertainment, food_drink, gift, groceries, health, insurance, other, shopping, subscriptions, transport, travel.
Merchant: {Merchant}
```

### 3. Build the link

In Fynfo, open the capture page, expand "Set up the Apple Pay Shortcut" and tap **Copy my link**. It copies your own address already filled in.

Add one Text action and paste it. Then replace each `<...>` part with the matching variable from the Transaction (and, if you did step 2, the Use Model result):

```text
https://<your-fynfo-domain>/dashboard/expenses/capture#amt=<Amount>&merchant=<Merchant>
```

Only if you did step 2, add `&cat=<Model result>` after the merchant part.

Insert Amount as it is, currency symbol included. Do not strip it to digits: it may be the only sign that a tap is foreign.

| Part       | Insert this variable           |
| ---------- | ------------------------------ |
| `amt`      | Amount                         |
| `merchant` | Merchant                       |
| `cat`      | Optional. The Use Model result |
| `at`       | Optional, see below            |

You no longer need URL Encode actions or a date action. Fynfo reads merchant names as typed, including `&`, `+`, `%` and spaces. If `at` is left out, Fynfo uses the time the page opened, which is normally seconds after the tap.

Older Shortcuts keep working: links that URL Encode the values and end with `&at=<Current Date, ISO 8601>` are still accepted. An `at` value, if you include one, must be ISO 8601 with the time zone offset (for example `+08:00`) or it is rejected.

### 4. Open the link

Add an Open URLs action and give it the Text from step 3. Save the automation.

## What happens after a tap

1. Safari opens the Fynfo capture page.
2. If your vault is locked, Fynfo asks for your PIN. Once unlocked, the category comes from your merchant rules (those for any bank), then your past expenses at the same merchant, then `cat`, then `other`.
3. The expense saves automatically when the page opens (right after PIN entry if it was locked). There is no Save button to tap.
4. Use Undo if it was a mistake, and change the category later if it is wrong.

If the same tap was already saved, Fynfo says "Already saved". You can choose "Save as new anyway" if it really is a second purchase.

## What the page accepts

If any required value is missing or invalid, the page shows "Nothing to capture" and saves nothing.

| Field      | Rule                                                                                                                                                                |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `amt`      | Greater than 0, up to 12 whole digits and 2 decimals, commas allowed between thousands. It may carry one currency symbol or code, such as `$`, `S$`, `US$` or `SGD` |
| `cur`      | Optional, for older links. A currency symbol or code. Anything unrecognised counts as a foreign currency                                                            |
| `merchant` | 1 to 256 characters                                                                                                                                                 |
| `card`     | Optional, sent by older links. Up to 128 characters                                                                                                                 |
| `cat`      | One of the allowed categories in the prompt. Anything else becomes `other`                                                                                          |
| `at`       | Optional. ISO 8601 date and time with offset, at most 1 day ahead and 400 days back. Missing means now                                                              |

The whole link after the `#` must be 2048 characters or fewer. A tap is in SGD unless `amt` or `cur` names another currency; a plain `$` counts as SGD. A tap in a foreign currency is not saved automatically. Fynfo flags it for review so you can fill in the SGD amount.

## How it works with statement import

When you import a DBS, Citibank or HSBC card statement, Fynfo compares each statement row with your captured expenses. A row is matched and skipped (not saved twice) only when all of these hold:

- The SGD amount is exactly the same.
- The dates are no more than 3 days apart.
- The match is one to one. If two charges on the same card have the same amount in that window, nothing is skipped automatically.

Merchant names are not compared, because Wallet and statements often word them differently.

Fynfo never skips refunds or credits, foreign currency charges, rows whose amount differs (for example petrol or hotel holds).

Matching rows are skipped automatically. They are listed on the import screen, and each has an Undo button. Undo puts the row back for review so it is saved as a normal imported expense.

After the import, any captured expense inside the statement period that has no statement row is listed, with Keep and Delete options. Nothing is deleted automatically.

## Limitations

- iOS automations occasionally do not fire. When that happens there is no capture and no warning.
- A tap while the phone is offline opens a page that cannot load, and that tap is not captured. If the page loads but the save fails, the capture is kept under "Pending captures" on that device and retries when you are online and your vault is unlocked (open the capture page to trigger it). Use Retry now or Discard on each entry.
- The statement import is the source of truth. A missed tap simply shows up as a normal row to review during import.

## Troubleshooting

| What you see                                                                  | What it means                                                                                    | What to do                                                                                                                                                                              |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "Nothing to capture. This page saves an Apple Pay tap sent by your Shortcut." | The page opened with no valid data, or a value was rejected                                      | Open the Shortcut and check the link in the Text action. Check the date has a timezone offset, the amount is one number with at most one currency symbol or code, and no value is empty |
| "Check the amount, merchant and card."                                        | A field was edited to something invalid before saving                                            | Fix the amount (above 0, up to 2 decimals), merchant and card, then try again                                                                                                           |
| "Could not save right now. Try again."                                        | The save failed, often a locked vault or a network problem                                       | Unlock with your PIN, check your connection, and try again                                                                                                                              |
| Category is always `other`                                                    | No merchant rule or past expense covers the merchant, and no Use Model result matched a category | Add a merchant rule, or save it once with the right category so later taps at that merchant reuse it. If using Use Model, check the prompt and Merchant variable                        |
| Merchant looks cut off or garbled                                             | The name contains `&` followed by a word and `=`; URL Encode that value                          | Add URL Encode for Merchant and category                                                                                                                                                |
| A tap was not captured                                                        | The automation did not fire or the phone was offline                                             | Add the expense by hand, or leave it for the statement import                                                                                                                           |
| Statement row was not auto-matched                                            | Different amount, date more than 3 days apart, or foreign currency                               | Review the row normally                                                                                                                                                                 |
