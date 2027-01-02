# Walks

## Walkthrough

A walkthrough of a change request reads its text and its files from the Git host, with the account of the request and without a saved binding of the folder.

Each host answers in its own way.

## GitHub

GitHub gives the text and the data of a pull request at one address, so `texts` says which one a scene asks for.

## Old server

The old server remembers the model list for a while, so only its first generation asks for it.

Both sides of a file are read at once there, and the second read may still go out when the first failed.

## Proxy

The proxy of the settings is for other services; Git hosts are asked past it, here past one nobody runs.

## Linked

`linked` belongs to the source, and beside it the word opens nothing.
