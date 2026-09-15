# Reproducible test runner (same image as the nightly job, so visual baselines match).
# Keep the tag in sync with @playwright/test in package-lock.json.
FROM mcr.microsoft.com/playwright:v1.56.1-noble

WORKDIR /work
COPY package.json package-lock.json ./
RUN npm ci
COPY . .

ENV CI=true
# e.g. docker run --rm -e VISUAL=1 shop-tests npx playwright test --project=nonfunctional --update-snapshots
CMD ["npm", "test"]
