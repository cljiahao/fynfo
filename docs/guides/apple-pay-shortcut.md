# Apple Pay Shortcut setup guide

This guide sets up an iPhone Shortcut that records each Apple Pay tap in Fynfo. After a tap, Safari opens Fynfo with the expense filled in. You check the category and tap Save.

Replace `<your-fynfo-domain>` everywhere below with the address you use to open Fynfo.

## What it does and what stays private

- Every time you pay with a chosen card in Apple Pay, your iPhone builds a link to Fynfo and opens it.
- The tap details (amount, merchant, card, time) travel in the part of the link after the `#`. Browsers never send that part to a website's server, so Fynfo's server never receives it and cannot log it.
- The capture page reads the details in your browser, then removes them from the address bar straight away.
- The expense is encrypted with your vault key when you tap Save, like any other expense in Fynfo.
- One exception: if a save fails (no network or a server error), the amount, merchant, card, category and time are kept as plain text in this browser's local storage so Fynfo can retry. Nothing else is kept: never your PIN or vault key. An entry is removed when it saves, when you discard it, or after 7 days. At most 20 are kept. Clear your browser's site data to wipe them at once.

## Before you start

- An iPhone. Apple Intelligence is optional: it only powers the Use Model step that suggests a category.
- A Fynfo account and your vault PIN.
- The name of each card exactly as it appears in Apple Wallet. Spelling and capital letters must match.

## Install

Fynfo links to the Shortcut through an iCloud share link. Signed `.shortcut` files are not used: since iOS 15 an imported file is rejected unless it is signed, and an iCloud link needs no signing.

### Create the iCloud link (owner, once)

1. Build the Shortcut on your iPhone by following "Set it up" below.
2. In the Shortcuts app, touch and hold the Shortcut (or open its menu), tap Share, then Copy iCloud Link.
3. Paste the link into `CAPTURE_SHORTCUT_INSTALL_URL` in `src/features/expenses/constants.ts`. It must start with `https://www.icloud.com/shortcuts/`; anything else is ignored.
4. Deploy. The capture page then shows an "Install Shortcut" link in its setup help. While the constant is empty, no link is shown.

### Using the link

After installing, open the Shortcut and replace the Fynfo address in its Text action with your own (`https://<your-fynfo-domain>`). An iCloud link cannot carry a per-user address. The manual steps below remain the fallback. If Apple removes or breaks the link, create a new one and update the constant.

## Set it up

### 1. Add your cards in Fynfo

1. Open Fynfo and go to Settings.
2. In the Wallet cards section, tap Add card.
3. For each card, fill in three things:
   - Wallet card name: exactly as shown in Apple Wallet.
   - Bank: choose the card's bank.
   - Statement card label: the label you use when importing that card's statements.
4. Save. Wallet names must be unique.

### 2. Create the automation

1. Open the Shortcuts app on your iPhone.
2. Tap Automation, then New Automation, then Transaction.
3. Choose the cards to include.
4. Choose Run Immediately, so it does not ask each time.

### 3. Add the Use Model action (optional)

Skip this step if your phone has no Apple Intelligence or you do not want the delay. Fynfo then uses the category of your past expenses at the same merchant, and `other` for a merchant it has not seen. If you do add it, the category can be a slug or a label such as `Food & Drink`; matching ignores case. Add the Use Model action (the on-device model). Paste this prompt. Where it says `{Merchant}`, delete that word and insert the Transaction's Merchant variable instead. Set the output to text.

```text
Pick exactly one category for this card purchase. Reply with the category
word only, in lowercase, no punctuation.
Allowed: bills, charity, electronics, entertainment, food_drink, gift, groceries, health, insurance, other, shopping, subscriptions, transport, travel.
Merchant: {Merchant}
```

### 4. Build the link

In Fynfo, open the capture page, expand "Set up the Apple Pay Shortcut" and tap **Copy my link**. It copies your own address already filled in.

Add one Text action and paste it. Then replace each `<...>` part with the matching variable from the Transaction (and, if you did step 3, the Use Model result):

```text
https://<your-fynfo-domain>/dashboard/expenses/capture#amt=<Amount>&cur=<Currency>&merchant=<Merchant>&card=<Card or Pass>
```

Only if you did step 3, add `&cat=<Model result>` after the card part.

| Part       | Insert this variable           |
| ---------- | ------------------------------ |
| `amt`      | Amount                         |
| `cur`      | Currency                       |
| `merchant` | Merchant                       |
| `card`     | Card or Pass                   |
| `cat`      | Optional. The Use Model result |
| `at`       | Optional, see below            |

You no longer need URL Encode actions or a date action. Fynfo reads merchant and card names as typed, including `&`, `+`, `%` and spaces. If `at` is left out, Fynfo uses the time the page opened, which is normally seconds after the tap.

Older Shortcuts keep working: links that URL Encode the values and end with `&at=<Current Date, ISO 8601>` are still accepted. An `at` value, if you include one, must be ISO 8601 with the time zone offset (for example `+08:00`) or it is rejected.

### 5. Open the link

Add an Open URLs action and give it the Text from step 4. Save the automation.

## What happens after a tap

1. Safari opens the Fynfo capture page.
2. If your vault is locked, Fynfo asks for your PIN. The category then comes from your past expenses at the same merchant once unlocked.
3. The expense is shown filled in. Check the category and change it if it is wrong.
4. Tap Save.

If the same tap was already saved, Fynfo says "Already saved". You can choose "Save as new anyway" if it really is a second purchase.

## What the page accepts

If any required value is missing or invalid, the page shows "Nothing to capture" and saves nothing.

| Field      | Rule                                                                                                   |
| ---------- | ------------------------------------------------------------------------------------------------------ |
| `amt`      | A number with up to 2 decimal places, greater than 0                                                   |
| `cur`      | 3 letters, for example SGD. If empty, it is treated as SGD                                             |
| `merchant` | 1 to 256 characters                                                                                    |
| `card`     | 1 to 128 characters                                                                                    |
| `cat`      | One of the allowed categories in the prompt. Anything else becomes `other`                             |
| `at`       | Optional. ISO 8601 date and time with offset, at most 1 day ahead and 400 days back. Missing means now |

The whole link after the `#` must be 2048 characters or fewer. For a tap in a foreign currency, Fynfo shows an amount field to fill in with the SGD amount.

## How it works with statement import

When you import a DBS, Citibank or HSBC card statement, Fynfo compares each statement row with your captured expenses. A row is matched and skipped (not saved twice) only when all of these hold:

- The captured card maps to the card label you chose for the import.
- The SGD amount is exactly the same.
- The dates are no more than 1 day apart.
- The match is one to one. If two charges on the same card have the same amount in that window, nothing is skipped automatically.

Merchant names are not compared, because Wallet and statements often word them differently.

Fynfo never skips refunds or credits, foreign currency charges, rows whose amount differs (for example petrol or hotel holds), or taps from cards with no entry in Settings.

Matched rows are listed on the import screen, and each has an Undo button. Undo puts the row back for review so it is saved as a normal imported expense.

After the import, any captured expense inside the statement period that has no statement row is listed, with Keep and Delete options. Nothing is deleted automatically.

## Limitations

- iOS automations occasionally do not fire. When that happens there is no capture and no warning.
- A tap while the phone is offline opens a page that cannot load, and that tap is not captured. If the page loads but the save fails, the capture is kept under "Pending captures" on that device and retries when you are online and your vault is unlocked (open the capture page to trigger it). Use Retry now or Discard on each entry.
- The statement import is the source of truth. A missed tap simply shows up as a normal row to review during import.

## Troubleshooting

| What you see                                                                  | What it means                                                                                  | What to do                                                                                                                                         |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| "Nothing to capture. This page saves an Apple Pay tap sent by your Shortcut." | The page opened with no valid data, or a value was rejected                                    | Open the Shortcut and check the link in the Text action. Check the date has a timezone offset, the amount is a plain number, and no value is empty |
| "Check the amount, merchant and card."                                        | A field was edited to something invalid before saving                                          | Fix the amount (above 0, up to 2 decimals), merchant and card, then Save again                                                                     |
| "Could not save right now. Try again."                                        | The save failed, often a locked vault or a network problem                                     | Unlock with your PIN, check your connection, and try again                                                                                         |
| Category is always `other`                                                    | The merchant has no past expenses, or the Use Model result did not match a category            | Save it once with the right category; later taps at that merchant reuse it. If using Use Model, check the prompt and Merchant variable             |
| Merchant looks cut off or garbled                                             | The name contains `&` followed by a word and `=`; URL Encode that value                        | Add URL Encode for Merchant, Card and category                                                                                                     |
| A tap was not captured                                                        | The automation did not fire or the phone was offline                                           | Add the expense by hand, or leave it for the statement import                                                                                      |
| Statement row was not auto-matched                                            | Different amount, date more than 1 day apart, foreign currency, or the card is not in Settings | Review the row normally. Check Wallet card name and label in Settings                                                                              |
