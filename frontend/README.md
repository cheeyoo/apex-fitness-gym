# Apex frontend

React/Vite frontend for Apex Fitness Gym. See the [project README](../README.md) for full setup, database requirements, integrations, and deployment, and the [demonstration script](../docs/DEMO_SCRIPT.txt) for the presentation walkthrough.

From this folder:

```powershell
npm ci
npm run dev
```

The development server binds to `127.0.0.1` and proxies `/api` to `http://127.0.0.1:5000`. Start the backend separately. For the default local and Vercel configuration, no frontend environment file is required. `VITE_API_URL` can override the API base URL for other deployments; never place private provider credentials in a `VITE_` variable.

Validation:

```powershell
npm test
npm run lint
npm run build
```

`npm run preview` previews the built frontend only; it does not start the backend or recreate the development API proxy. Use both development servers for the documented local walkthrough.
