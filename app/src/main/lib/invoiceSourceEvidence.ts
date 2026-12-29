// A confirmed source row can differ from a legacy invoice's date. Keep the
// evidence separately: replaying Excel must not create another sale or movement.
export const INVOICE_SOURCE_EVIDENCE_SCHEMA = `
  CREATE TABLE IF NOT EXISTS invoice_source_evidence (
    invoice_id INTEGER PRIMARY KEY REFERENCES invoices(id),
    source_date TEXT NOT NULL,
    source_note TEXT NOT NULL,
    product_name TEXT NOT NULL,
    quantity INTEGER NOT NULL CHECK(quantity > 0),
    amount REAL NOT NULL CHECK(amount >= 0),
    file_sha256 TEXT NOT NULL,
    sheet TEXT NOT NULL,
    row_number INTEGER NOT NULL CHECK(row_number > 0),
    confirmation TEXT NOT NULL
  );
`
