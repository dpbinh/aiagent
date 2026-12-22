#!/usr/bin/env bash
input=$(cat)

PERCENT=$(echo "$input" | jq -r '.context_window.used_percentage // 0')

if [ "$PERCENT" -lt 40 ]; then
  CTX_ICON="🟢"
elif [ "$PERCENT" -lt 60 ]; then
  CTX_ICON="🟡"
else
  CTX_ICON="🔴"
fi

echo "$CTX_ICON Context: ${PERCENT}%"
