# Settings live in the database and override the environment

The service read every value from environment variables at start, so each change needed an edit of the `.env` file and a restart. The owner now changes the settings in 'Settings'. A value that the owner saved there is stored in the database and is used before the environment variable with the same purpose. The environment variable stays as the starting value, so an existing `.env` file keeps working. An empty setting means the environment variable, or the default. We considered a version of 'Settings' that only shows the values, and a version that writes the `.env` file. The first one does not remove the restart. The second one needs write access to a file outside the data folder, and the process would still need a restart to read it.

The page has no login. For this reason the API never returns a secret: the page learns only whether a secret is set. A stored secret is also never sent to a new address. When the address of a service changes, the owner must type the secret of that service again.

## Consequences

- The service starts without the secrets that it needs. It runs no check and no download until they are set, and the page names the missing settings.
- A saved setting works without a restart. The service builds its clients again after a save, and a round or job that is running finishes with the old values.
- The port and the path of the database stay environment variables only, because the process needs them before it can read the database.
- Secrets are stored as plain text in the database file. The `.env` file on the same disk holds the same secrets as plain text.
- The value in the `.env` file can differ from the value that the service uses. 'Settings' shows the value in use.
