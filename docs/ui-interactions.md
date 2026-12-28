# Website interactions

Design reference: [Chantakorn interaction board in Figma](https://www.figma.com/design/YDeizyGXhXZe6B98uJTR7S?node-id=7-5). The board uses editable Prompt text, reusable card/viewer variants, brand variables, and an actual published property photo.

- Property cards link to the listing and have one heart button for saving it. Hover and focus add a subtle gold outline. Saving a favorite triggers a brief heart animation and updates `aria-pressed`.
- The home hero uses a finite entrance sequence. Its primary call to action has a brief sheen on hover or keyboard focus.
- The property gallery supports touch swipes, a fullscreen viewer, 2× zoom and drag-to-pan. Arrow keys change photos, Escape closes the viewer, Tab remains within its controls, and closing restores the original focus and page scrolling.
- Changing photos resets zoom. Intentional horizontal swipes change photos; vertical scrolling and short gestures do not. Empty galleries show an explicit empty state.
- New effects honor `prefers-reduced-motion`. No added animation runs continuously; no new library or service is required.

Verification covers gesture thresholds, empty/single-photo navigation, zoom reset, focus cycling, scroll restoration, and preventing a swipe from accidentally opening the viewer. Browser checks include desktop controls and a 390×844 mobile layout. The temporary Figma capture script is excluded from the source delivered to production.

## Homepage discovery

- The hero links to featured properties and the selling form. The search form filters by listing type, district and budget. Switching between purchase and rental clears the price limit.
- The gallery shows counts from published listings. On narrow screens visitors can swipe between cards, use arrows to browse photos and tap the heart to save a listing.
- The LINE button clears the bottom navigation and the device safe area. On narrow homepages, the navigation already provides LINE access.

Check the gallery at 320, 360 and 390 pixels wide. Save a listing, open Favorites and remove it. Check that the remaining saved listings stay in order and the LINE link remains accessible. Verify safe-area spacing on a physical iPhone when available.
