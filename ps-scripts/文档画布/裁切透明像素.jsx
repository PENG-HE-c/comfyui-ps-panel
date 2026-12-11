/*
 * TrimTransparentPixels.jsx
 * Trims all transparent pixels from the edges of the document.
 * Quick one-click trim with optional padding.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;
    var savedUnits = app.preferences.rulerUnits;

    try {
        app.preferences.rulerUnits = Units.PIXELS;

        var origW = Math.round(doc.width.as("px"));
        var origH = Math.round(doc.height.as("px"));

        var dlg = new Window("dialog", "Trim Transparent Pixels");

        dlg.add("statictext", undefined, "Current: " + origW + " x " + origH + " px");

        var trimPanel = dlg.add("panel", undefined, "Trim Based On");
        trimPanel.orientation = "column";
        trimPanel.alignChildren = ["left", "center"];
        var transRadio = trimPanel.add("radiobutton", undefined, "Transparent pixels");
        var topLeftRadio = trimPanel.add("radiobutton", undefined, "Top left pixel color");
        var bottomRightRadio = trimPanel.add("radiobutton", undefined, "Bottom right pixel color");
        transRadio.value = true;

        var padGrp = dlg.add("group");
        padGrp.add("statictext", undefined, "Add padding after trim (px):");
        var padField = padGrp.add("edittext", undefined, "0");
        padField.characters = 6;

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Trim", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        if (dlg.show() !== 1) return;

        var trimType;
        if (transRadio.value) trimType = TrimType.TRANSPARENT;
        else if (topLeftRadio.value) trimType = TrimType.TOPLEFT;
        else trimType = TrimType.BOTTOMRIGHT;

        var padding = parseInt(padField.text, 10);

        // trim throws a raw error on documents with no transparency
        // (flattened/Background-only docs)
        try {
            doc.trim(trimType, true, true, true, true);
        } catch (eTrim) {
            alert("Nothing to trim \u2014 the document has no transparent edge pixels.");
            return;
        }

        if (padding > 0) {
            var newW = doc.width.as("px") + padding * 2;
            var newH = doc.height.as("px") + padding * 2;
            doc.resizeCanvas(UnitValue(newW, "px"), UnitValue(newH, "px"), AnchorPosition.MIDDLECENTER);
        }

        var finalW = Math.round(doc.width.as("px"));
        var finalH = Math.round(doc.height.as("px"));

        var savedPixels = Math.max(0, origW * origH - finalW * finalH);

        alert("Trimmed: " + origW + "x" + origH + " \u2192 " + finalW + "x" + finalH + " px\n" +
              "Saved: " + savedPixels + " pixels");

    } catch (e) {
        alert("Error: " + e.message);
    } finally {
        app.preferences.rulerUnits = savedUnits;
    }
})();
