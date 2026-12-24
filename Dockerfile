# One image with everything: the web app, the API, live updates and the control panel.
FROM node:22-slim AS web
WORKDIR /mobile
COPY mobile/package.json mobile/package-lock.json ./
RUN npm ci --no-fund --no-audit
COPY mobile/ ./
RUN npx expo export --platform web --output-dir /web

FROM python:3.13-slim
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
WORKDIR /app
COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/ .
COPY --from=web /web ./webapp
RUN SECRET_KEY=build-only python manage.py collectstatic --noinput \
    && groupadd --gid 1000 secrets \
    && useradd --system --create-home --shell /bin/bash --groups secrets app \
    && install -d -m 0700 -o app /home/app/.ssh  # the home and shell are for Render's Shell page, group 1000 for its Secret Files
USER app
EXPOSE 8000
CMD ["sh", "-c", "python manage.py migrate --noinput && python manage.py ensure_admin && exec daphne -b 0.0.0.0 -p ${PORT:-8000} config.asgi:application"]
