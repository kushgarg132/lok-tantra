# Legacy

`k8s/`, `terraform/` and `scripts/` here date from before the backend/frontend split (Epic 6). The VM deploy (Story 5.5) does not use them: the API and the worker build from `backend/Dockerfile` and `backend/Dockerfile.worker`, and the frontend deploys to Vercel. Kept for reference only.
