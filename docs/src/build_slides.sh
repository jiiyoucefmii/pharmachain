#!/bin/bash
E="/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
D="C:/Users/jimmi/Desktop/baatchia/docs"
"$E" --headless=new --disable-gpu --no-pdf-header-footer --print-to-pdf="$D/Presentation_PharmaChain_Group10_S2.pdf" "file:///$D/src/slides.html" 2>&1 | grep -i -E "bytes written"
