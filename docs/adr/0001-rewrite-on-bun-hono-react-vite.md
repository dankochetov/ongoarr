# Rewrite the service on Bun, Hono, React and Vite

The service was one Python standard-library file that served one hand-written page. The page is rebuilt as presentational components that Storybook shows in every state, and the server gets several sources for one followed series in the same release. We rewrite the server in TypeScript on Bun with Hono, and we build the page with React and Vite. Hono's RPC client gives typed calls between the server and the page, React components can be shown in isolation, one language covers both sides, and the owner knows this stack well.

## Consequences

- The Docker image changes from a Python base to a Bun base, and the image build now runs a Vite build.
- The SQLite file of the Python service stays in use. The first start of the new service migrates it.
- Tests cover pure functions and component stories. The code that calls Sonarr, qBittorrent and Jackett is checked by hand on the server.
