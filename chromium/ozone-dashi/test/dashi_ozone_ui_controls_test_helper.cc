// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#include "base/notreached.h"

namespace ui {

class OzoneUIControlsTestHelper;

// Interactive UI tests drive the platform's input; the Metal host owns
// dashi's input, so they don't run on it (yet). The symbol has to exist:
// //ui/ozone's test constructor list names one per platform.
OzoneUIControlsTestHelper* CreateOzoneUIControlsTestHelperDashi() {
  NOTREACHED();
}

}  // namespace ui
