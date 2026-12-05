#!/bin/bash
E="/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
D="C:/Users/jimmi/Desktop/baatchia/docs"
"$E" --headless=new --disable-gpu --no-pdf-header-footer --print-to-pdf="$D/Report_PharmaChain_Group10_S2.pdf" "file:///$D/src/report.html" 2>&1 | grep -i -E "bytes|error" | grep -v sync
