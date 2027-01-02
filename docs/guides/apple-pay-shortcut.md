# Apple Pay Shortcut setup guide

This guide sets up an iPhone Shortcut that records each Apple Pay tap in Fynfo. It runs in the background: Safari does not open, and the tap is filed the next time you unlock Fynfo. The [old link method](#old-link-method-fallback) is there if the background Shortcut does not work.

Replace `<your-fynfo-domain>` everywhere below with the address you use to open Fynfo.

## What it does and what stays private

- When you pay with a chosen card in Apple Pay, your iPhone sends the tap (amount, merchant and, if you use it, a category) to `/api/capture` on Fynfo over HTTPS.
- Fynfo seals the tap to your capture public key before storing it. Only your unlocked vault can open it.
- The capture key can only add a tap. It cannot read your data. It is held in the Shortcut, so never share a Shortcut that holds your key.
- The filed expense is encrypted with your vault key, like any other expense in Fynfo.

## Before you start

- An iPhone.
- A Fynfo account and your vault PIN.
- A capture key: open Apple Pay setup in Fynfo (under Spending, Transactions tab), create one and copy it. It is shown only once.
- Optional, for the Use Model step that suggests a category: an iPhone 15 Pro, 15 Pro Max, or iPhone 16 or later, with Apple Intelligence on.

## Install

Fynfo links to the Shortcut through an iCloud share link. Signed `.shortcut` files are not used: since iOS 15 an imported file is rejected unless it is signed, and an iCloud link needs no signing.

### Create the iCloud link (owner, once)

1. Build the Shortcut on your iPhone by following "Set it up" below. Never share a Shortcut that holds your key: before sharing, replace the key in the Authorization header with placeholder text.
2. In the Shortcuts app, touch and hold the Shortcut (or open its menu), tap Share, then Copy iCloud Link.
3. Paste the link into `CAPTURE_SHORTCUT_INSTALL_URL` in `src/features/expenses/constants.ts`. It must start with `https://www.icloud.com/shortcuts/`; anything else is ignored.
4. Deploy. The setup help then shows an "Install Shortcut" link. While the constant is empty, no link is shown.

### Using the link

On iOS 27 a shared Shortcut carries its automation. After you install it from the iCloud link:

1. Open the Shortcut, tap Edit and check the trigger: the automation may arrive switched off and the cards may not carry over.
2. Paste your capture key into the Authorization header, after `Bearer `.
3. Check that the address in Get contents of is your own: `https://<your-fynfo-domain>/api/capture`.

The manual steps below remain the alternative. If Apple removes or breaks the link, create a new one and update the constant.

## Set it up

Labels are as shown on iOS 27.

1. **Create a capture key** in Apple Pay setup and copy it.
2. **Add the trigger.** Create a shortcut, tap Edit, then Automation, and choose Transaction. The first block reads "When Any Card is tapped"; tap "Any Card" to pick cards. The arrow beside it opens Categories (leave Any Category), Merchants (leave Any Merchant), Automation (keep it on) and Notify (can stay off).
3. **Let it run without asking.** Apple documents a switch under Edit, Info, Privacy called "Allow Running When Locked". Turn it on, and check it first if taps are not saved while the phone is locked. Set any action that still asks to run automatically.
4. **Add "If Merchant has any value".** Everything below goes inside it, before its End If. Pick Merchant, not Amount: Fynfo rejects a tap with no merchant, such as public transport. Fares come in with the statement import.
5. **Optional: Use Model** (On-Device). It has not been tested with the phone locked. Paste this prompt. Where it says `{Merchant}`, delete that word and insert the Transaction's Merchant variable instead. Set the output to text.

   ```text
   Pick exactly one category for this card purchase. Reply with the category
   word only, in lowercase, no punctuation.
   Allowed: bills, charity, electronics, entertainment, food_drink, gift, groceries, health, insurance, other, shopping, subscriptions, transport, travel.
   Merchant: {Merchant}
   ```

   Without it, Fynfo picks the category from your merchant rules, then your past expenses at the same merchant, then its built-in list, and `other` when none applies.

6. **Add Get Contents of URL** (it reads "Get contents of") with `https://<your-fynfo-domain>/api/capture`. In its arrow, set Method to POST. Under Headers, tap "Add new header": `Authorization` = `Bearer <your capture key>`.
7. **Request Body: JSON.** Use "Add new field" for each Text field:

   | Field      | Value                                              |
   | ---------- | -------------------------------------------------- |
   | `amt`      | Amount, as it is. Do not strip the currency symbol |
   | `merchant` | Merchant                                           |
   | `cat`      | Only with Use Model: its result                    |

8. **Add Get Dictionary Value** for `result`. It reads "Get Value for result in Contents of URL".
9. **Add a Text action** holding Dictionary Value. This makes the text comparison available in the next step.
10. **Add "If Text is not ok"**, then Show Notification "Fynfo did not save this tap" with the Amount and Merchant variables. Never put your capture key in it. Remove any old Open URLs action.

The result check must sit inside the Merchant If. Outside it, a skipped tap leaves Text empty and can show a false "did not save" alert.

```text
When Any Card is tapped
If Merchant has any value
    Use Model (optional)
    Get contents of https://<your-fynfo-domain>/api/capture
    Get Value for result in Contents of URL
    Text: Dictionary Value
    If Text is not ok
        Show Notification
    End If
End If
```

To test, make a small purchase, then unlock Fynfo. The play button has no tap to read from.

On iOS 26 and earlier: Shortcuts app, Automation tab, New Automation, Transaction (may show as "Wallet"), Run Immediately, then add the actions from step 4.

If your automation already works, you do not need to redo it.

## What happens after a tap

1. The Shortcut sends the tap. A saved tap is silent.
2. The next time you unlock Fynfo, it files the tap as an expense. The category comes from your merchant rules (those for any bank), then your past expenses at the same merchant, then the built-in list, then `cat`, then `other`.
3. A tap in a foreign currency, or one that looks like a duplicate, is not filed on its own. It waits for you to review it.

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
- An offline background tap is not retried.
- The "Fynfo did not save this tap" notification means Fynfo did not answer `ok`. Add that expense by hand, or leave it for the statement import.
- The statement import is the source of truth. A missed tap simply shows up as a normal row to review during import.

## Troubleshooting

| What you see                                 | What to do                                                                                              |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| "Fynfo did not save this tap"                | Check the address, the Authorization header (a revoked key fails) and that `amt` and `merchant` are set |
| Taps fail on mobile data                     | Try checking Settings, Apps, Wallet, Mobile Data                                                        |
| Taps are not saved while the phone is locked | Check "Allow Running When Locked" (step 3)                                                              |
| An alert for a tap with no merchant          | Move the result check inside the Merchant If                                                            |
| Category is always `other`                   | Add a merchant rule, or save it once with the right category. If using Use Model, check the prompt      |
| A tap was not captured                       | Add the expense by hand, or leave it for the statement import                                           |
| Statement row was not auto-matched           | Different amount, date more than 3 days apart, or foreign currency. Review the row normally             |

## Old link method (fallback)

Use this only if the background Shortcut does not work. Do not run both automations. After a tap, Safari opens Fynfo with the expense filled in, and Fynfo saves it for you.

- The tap details travel in the part of the link after the `#`. Browsers never send that part to a website's server.
- The capture page reads the details in your browser, then removes them from the address bar straight away.
- If a save fails, the amount, merchant, card, category and time are kept as plain text in this browser's local storage so Fynfo can retry. Nothing else is kept: never your PIN or vault key. An entry is removed when it saves, when you discard it, or after 7 days. At most 20 are kept. Clear your browser's site data to wipe them at once.

Set up the trigger as in steps 2 and 3 above, then build and open the link.

### Build the link

In Fynfo, open Apple Pay setup, expand "Old link method (fallback)" and tap **Copy my link**. It copies your own address already filled in.

Add one Text action and paste it. Then replace each `<...>` part with the matching variable from the Transaction (and, if you did step 5 of "Set it up", the Use Model result):

```text
https://<your-fynfo-domain>/dashboard/expenses/capture#amt=<Amount>&merchant=<Merchant>
```

Only if you did step 5, add `&cat=<Model result>` after the merchant part.

Insert Amount as it is, currency symbol included. Do not strip it to digits: it may be the only sign that a tap is foreign.

| Part       | Insert this variable           |
| ---------- | ------------------------------ |
| `amt`      | Amount                         |
| `merchant` | Merchant                       |
| `cat`      | Optional. The Use Model result |
| `at`       | Optional, see below            |

You no longer need URL Encode actions or a date action. Fynfo reads merchant names as typed, including `&`, `+`, `%` and spaces. If `at` is left out, Fynfo uses the time the page opened, which is normally seconds after the tap.

Older Shortcuts keep working: links that URL Encode the values and end with `&at=<Current Date, ISO 8601>` are still accepted. An `at` value, if you include one, must be ISO 8601 with the time zone offset (for example `+08:00`) or it is rejected.

### Open the link

Add an Open URLs action and give it the Text from "Build the link". Save the shortcut.

### What happens after a tap with the link

1. Safari opens the Fynfo capture page.
2. If your vault is locked, Fynfo asks for your PIN. Once unlocked, the category is chosen as above.
3. The expense saves automatically when the page opens (right after PIN entry if it was locked). There is no Save button to tap.
4. Use Undo if it was a mistake, and change the category later if it is wrong.

If the same tap was already saved, Fynfo says "Already saved". You can choose "Save as new anyway" if it really is a second purchase.

### What the page accepts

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

### Link method limitations and troubleshooting

A tap while the phone is offline opens a page that cannot load, and that tap is not captured. If the page loads but the save fails, the capture is kept under "Pending captures" on that device and retries when you are online and your vault is unlocked (open the capture page to trigger it). Use Retry now or Discard on each entry.

| What you see                                                                  | What it means                                                           | What to do                                                                                                                                                                              |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "Nothing to capture. This page saves an Apple Pay tap sent by your Shortcut." | The page opened with no valid data, or a value was rejected             | Open the Shortcut and check the link in the Text action. Check the date has a timezone offset, the amount is one number with at most one currency symbol or code, and no value is empty |
| "Check the amount, merchant and card."                                        | A field was edited to something invalid before saving                   | Fix the amount (above 0, up to 2 decimals), merchant and card, then try again                                                                                                           |
| "Could not save right now. Try again."                                        | The save failed, often a locked vault or a network problem              | Unlock with your PIN, check your connection, and try again                                                                                                                              |
| Merchant looks cut off or garbled                                             | The name contains `&` followed by a word and `=`; URL Encode that value | Add URL Encode for Merchant and category                                                                                                                                                |
