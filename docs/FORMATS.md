# Insurance companies' own formats

Each insurance company can have its own Excel or Word form for each type of endorsement. The client fills in that form in the portal,
and the completed file is emailed to that company. Nobody has to convert anything.

## Add a format

1. Administration, Insurance companies, Add. Enter the name, the endorsement email and the domains the company replies from, then **Save and add formats**. For an existing company, click **Formats**.
2. Next to the type of endorsement, click **Add format** and choose the company's `.xlsx`, `.xls` or `.docx` file. Tick more types, or **All types of endorsement**, if the same file is used for them.
3. The portal finds the blanks. Check the picture and the list of fields:
   - *Filled in by*: the client, or automatic (policy number, insured name, serial number, reference, today's date and so on).
   - Kind of answer, whether it is required, and the choices of a list.
   - Remove what must stay empty, such as a signature or "for office use".
   - *Sheet to fill in*: a file with sheets such as Addition, Deletion and Correction is matched to the type by itself. Add the same file once per type.
   - *Left empty*: premium, tax, pro rata and "RO/BO remarks" columns belong to the insurer, so clients are not asked for them. One click brings a column back.
4. **Download an example** and open it. Save when it looks right.

What the portal recognises by itself: `*` and "Mandatory" lines above the headings, drop-down lists, lists of allowed values on another sheet, codes such as "A - Addition, D - Deletion",
text already written in every row (such as "Addition of member"), the way dates must be written, and Age, which it works out from the date of birth.
Colours are not read: if a company marks mandatory columns only by colour, tick *Required* yourself.

Take a moment for step 3. The portal recognises usual wording, but only you know what the company means.

## If a blank is not found

- **Excel:** Add a field, and type the cell (`C5`), or the column of the list (`C`).
- **Word:** type `{{Name of the field}}` at that place in the file, save it and choose it again.
- **PDF, .doc:** ask the company for the Excel or Word version, or save a .doc as `.docx`. An old `.xls` file works as it is, and the company gets an `.xls` back; only one with formulas in the list must be saved as `.xlsx`.

## What the client sees

The client chooses the insurance company, then the policy and the type of endorsement. The company's form appears and fills in while the client types. The client can download a draft.
For many changes at once, the client downloads the company's own list, fills it in and uploads it. If the company's file has no Excel list,
the portal gives a simple list with the same questions and fills in the company's form from it.

## What the company receives

An email with the reference and policy details in the text, and the completed file attached, together with the client's documents.
The wording is set per company under Insurance companies. For bulk uploads, each company is set to one email per record, or one per batch.

## Changing a format

**Replace** or **Fields** makes a new version. Requests already submitted keep their completed file. A type without a format uses the standard form, and the client is told so. Add a format for every type you want on the company's own form.
