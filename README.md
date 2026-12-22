# EBENEZER SHOP — Admin-only sales workspace

This updated first-stage interface follows the requested in-shop workflow:
- Administrator records the customer name and the products/quantities picked.
- Product prices are controlled from Products & prices.
- Cash sale: complete the sale and create an itemized receipt.
- M-PESA: shows the STK Push flow location; a live Safaricom Daraja server integration is still required and no real prompt is sent in this preview.
- Credit: records the customer, items and outstanding balance in Credit customers.
- Credit customers can be opened and repayments recorded; the balance updates.
- Receipts can be printed or saved as PDF from the print dialog, and a WhatsApp message can be prepared.

## Run the interface preview
1. Install Node.js.
2. In this folder run `npm install`.
3. Run `npm run dev` and open the local URL shown by Vite.

## Important preview limitation
This is a front-end preview. Demo records are stored in the browser on the current device only. There is no secure login or shared database yet. Do not use it as the live shop ledger and do not enter real customer data. The next stage is to connect a new Supabase project, add multi-administrator authentication and database-backed records, and then implement secure Daraja STK Push/callback verification and WhatsApp Business delivery. The original Supabase schema is retained in `sql/schema.sql` for the database integration stage.
