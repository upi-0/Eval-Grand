# syntax=docker/dockerfile:1

FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    SE_CACHE_PATH=/opt/selenium-cache

# Install official Google Chrome Stable (x86_64)
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
    gnupg \
    && install -d -m 0755 /usr/share/keyrings \
    && curl -fsSL https://dl.google.com/linux/linux_signing_key.pub \
       | gpg --dearmor -o /usr/share/keyrings/google-chrome.gpg \
    && echo "deb [arch=amd64 signed-by=/usr/share/keyrings/google-chrome.gpg] http://dl.google.com/linux/chrome/deb/ stable main" \
       > /etc/apt/sources.list.d/google-chrome.list \
    && apt-get update \
    && apt-get install -y --no-install-recommends google-chrome-stable \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY services/browser/requirements.txt /app/services/browser/requirements.txt
RUN pip install --no-cache-dir -r /app/services/browser/requirements.txt

# Pre-download matching chromedriver into SE_CACHE_PATH so replicas start immediately
RUN python -c "from selenium.webdriver.common.selenium_manager import SeleniumManager; print(SeleniumManager().binary_paths(['--browser', 'chrome']))"

COPY services/__init__.py /app/services/__init__.py
COPY services/bob.py /app/services/bob.py
COPY services/browser/__init__.py /app/services/browser/__init__.py
COPY services/browser/__main__.py /app/services/browser/__main__.py
COPY services/browser/driver.py /app/services/browser/driver.py
COPY services/browser/scroll.py /app/services/browser/scroll.py
COPY services/browser/stealth.js /app/services/browser/stealth.js

CMD ["python", "-u", "-m", "services.browser"]
