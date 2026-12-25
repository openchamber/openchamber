# Offer a wider table from the same width as React

`MarkdownTable.tsx` measures a table's room between its borders, 2 px less than
the column. It compares that room with the chat's to offer the expand button,
and gives it to the table and its buttons once the button is there.
TextView measured the whole column, so a chat just wide enough had no button.
A table that cannot expand still fills the column.
