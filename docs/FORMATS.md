# Insurance companies' own formats

Each insurance company can have its own Excel or Word form for each type of endorsement. The client fills in that form in the portal,
and the completed file is emailed to that company. Nobody has to convert anything.

## Add a format

1. Administration, Insurance companies, Add. Enter the name, the endorsement email and the domains the company replies from, then **Save and add formats**. For an existing company, click **Formats**.
2. Next to the type of endorsement, click **Add format** and choose the company's `.xlsx` or `.docx` file. Tick more types, or **All types of endorsement**, if the same file is used for them.
3. The portal finds the blanks. Check the picture and the list of fields:
   - *Filled in by*: the client, or automatic (policy number, insured name, serial number, reference, today's date and so on).
   - Kind of answer, whether it is required, and the choices of a list.
   - Remove what must stay empty, such as a signature or "for office use".
4. **Download an example** and open it. Save when it looks right.

Take a moment for step 3. The portal recognises usual wording, but only you know what the company means.

## If a blank is not found

- **Excel:** Add a field, and type the cell (`C5`), or the column of the list (`C`).
- **Word:** type `{{Name of the field}}` at that place in the file, save it and choose it again.
- **PDF, .xls, .doc:** ask the company for the Excel or Word version, or open the file and save it as `.xlsx` or `.docx`.

## What the client sees

The client chooses the insurance company, then the policy and the type of endorsement. The company's form appears and fills in while the client types. The client can download a draft.
For many changes at once, the client downloads the company's own list, fills it in and uploads it. If the company's file has no Excel list,
the portal gives a simple list with the same questions and fills in the company's form from it.

## What the company receives

An email with the reference and policy details in the text, and the completed file attached, together with the client's documents.
The wording is set per company under Insurance companies. For bulk uploads, each company is set to one email per record, or one per batch.

## Changing a format

**Replace** or **Fields** makes a new version. Requests already submitted keep their completed file. A type without a format uses the standard form, and the client is told so. Add a format for every type you want on the company's own form.
