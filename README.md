# SQL Query Generator (Website)

A simple, clean **offline** website that:
- Parses your `CREATE TABLE` schema (DDL)
- Lets you build **SELECT / INSERT / UPDATE / DELETE**
- Generates SQL for **SQL Server / MySQL / SQLite / PostgreSQL**
- Saves **History** in your browser

## Run (easy)
### Option A (recommended): local web server
```bash
cd sql-query-generator-website
python -m http.server 8000
```
Then open: http://localhost:8000

### Option B: open `index.html`
It works, but some browsers block clipboard/history features in file mode.

## Notes
- DDL parsing supports common formats. If your DDL is unusual, you can still build queries by manually selecting table/columns after schema is parsed.
