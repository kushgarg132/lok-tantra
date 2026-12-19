# sci-judgments fixtures (Story 5.11)

Hand-written. On 2026-12-18 `https://www.sci.gov.in/robots.txt` and `/judgements-judgement-date/` answered 403
("Access Denied", Akamai) to this VM, and the judgments-by-date search needs an image CAPTCHA, so nothing was fetched.

- `listing.html`: the results table with the site's column names. Rows: a 5-judge bench (in), a 2-judge bench (out),
  a row with no bench and no date (in, AI fallback; relative PDF link), a 7-judge judgment already known (out), a
  5-judge row without a PDF (out); a second PDF of row 1's judgment (same diary and date: ignored); a 5-judge bench
  written with "and"/"&" and the date only in the PDF file name (in); a link off sci.gov.in (out). The advocate cell
  carries a phone and email that must not reach the doc.
- `judgment.pdf`: a one-page PDF made with `ps2pdf`, for `pdfText()`, with a counsel block, a phone and an email that
  `stripCounsel()` / `redactPII()` must remove.

Before relying on a live run, compare a real saved results page with `listing.html` and fix `rowsOfHtml()`.
