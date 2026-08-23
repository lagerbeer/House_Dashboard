#!/bin/sh
# Appended to ~/.config/labwc/autostart on the Pi.
# Waits for the dashboard backend to come up, then launches Chromium fullscreen.

until curl -s http://localhost:3000 >/dev/null 2>&1; do
  sleep 1
done

# --password-store=basic skips libsecret/gnome-keyring: without it, Chromium's
# first attempt to touch its credential store pops a blocking "choose password
# for new keyring" dialog that covers the kiosk window with no way to dismiss
# it remotely.
(
  while true; do
    chromium \
      --kiosk \
      --noerrdialogs \
      --disable-infobars \
      --disable-session-crashed-bubble \
      --check-for-update-interval=31536000 \
      --overscroll-history-navigation=0 \
      --autoplay-policy=no-user-gesture-required \
      --password-store=basic \
      http://localhost:3000
    sleep 2
  done
) &
