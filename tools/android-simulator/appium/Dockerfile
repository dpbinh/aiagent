FROM node:22-bookworm-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends adb curl ca-certificates \
 && rm -rf /var/lib/apt/lists/*

RUN npm install -g appium@3 \
 && appium driver install uiautomator2

COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

EXPOSE 4723
ENTRYPOINT ["/entrypoint.sh"]
