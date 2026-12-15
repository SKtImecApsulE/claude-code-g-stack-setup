#!/bin/sh
# Builds dashboard/workbench.js from its two sources and the templates (embedded for the page's download buttons).
cd "$(dirname "$0")"
{ cat workbench.src.js; cat workbench.ui.src.js;
  printf "const WB_TEMPLATE_B64 = '%s';\n" "$(base64 -w0 ../templates/company_template.xlsx)"
  printf "const WB_EXAMPLE_B64 = '%s';\n" "$(base64 -w0 ../templates/reliance_example.xlsx)"; } > workbench.js
