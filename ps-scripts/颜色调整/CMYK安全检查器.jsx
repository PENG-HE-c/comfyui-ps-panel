/*
 * CMYKSafetyChecker.jsx
 * Checks for out-of-gamut colors that may not print correctly in CMYK.
 * Highlights problem areas and provides a conversion preview.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var savedUnits = app.preferences.rulerUnits;
    var savedDialogMode = app.displayDialogs;

    try {
        app.preferences.rulerUnits = Units.PIXELS;
        // Pasting between profile-mismatched documents otherwise pops the
        // profile-mismatch dialog and stalls the script.
        app.displayDialogs = DialogModes.NO;
        var doc = app.activeDocument;

        if (doc.mode !== DocumentMode.RGB) {
            alert("This script requires an RGB document.");
            return;
        }

        var dlg = new Window("dialog", "CMYK Safety Checker");

        var optPanel = dlg.add("panel", undefined, "Options");
        optPanel.orientation = "column";
        optPanel.alignChildren = ["left", "center"];

        var profileGrp = optPanel.add("group");
        profileGrp.add("statictext", undefined, "Target CMYK profile:");
        var profileDrop = profileGrp.add("dropdownlist", undefined, [
            "U.S. Web Coated (SWOP) v2",
            "Coated FOGRA39",
            "Japan Color 2001 Coated",
            "Uncoated FOGRA29"
        ]);
        profileDrop.selection = 0;

        var highlightChk = optPanel.add("checkbox", undefined, "Create gamut warning layer");
        highlightChk.value = true;

        var convertChk = optPanel.add("checkbox", undefined, "Create CMYK preview (separate document)");
        convertChk.value = false;

        var inkGrp = optPanel.add("group");
        inkGrp.add("statictext", undefined, "Max total ink (%) (not implemented):");
        var inkField = inkGrp.add("edittext", undefined, "300");
        inkField.characters = 6;

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Check", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        if (dlg.show() !== 1) return;

        var targetProfile = profileDrop.selection.text;
        var doHighlight = highlightChk.value;
        var doConvert = convertChk.value;

        if (!doHighlight && !doConvert) {
            alert("Select at least one output option.");
            return;
        }

        // Create gamut warning using Photoshop's built-in gamut warning
        if (doHighlight) {
            // Capture the source document's profile: the round-trip must return
            // to the source space, or the profile shift pollutes the gamut diff.
            var srcProfile = null;
            try { srcProfile = doc.colorProfileName; } catch (ePr) {}

            // Duplicate doc and convert to CMYK to find differences
            var checkDoc = doc.duplicate("CMYK_Check");
            checkDoc.flatten();

            // Store original RGB values by creating a snapshot
            var origDoc = checkDoc.duplicate("Original_RGB");

            // Convert to CMYK and back to the source RGB profile. A bare
            // changeMode(RGB) would land in the WORKING RGB space and inflate
            // the diff whenever the document profile differs from it.
            checkDoc.convertProfile(targetProfile, Intent.RELATIVECOLORIMETRIC, true, true);
            if (srcProfile) {
                try {
                    checkDoc.convertProfile(srcProfile, Intent.RELATIVECOLORIMETRIC, true, true);
                } catch (eBk) {
                    checkDoc.changeMode(ChangeMode.RGB);
                }
            } else {
                checkDoc.changeMode(ChangeMode.RGB);
            }

            // Difference the two to find out-of-gamut areas.
            // Copy acts on the ACTIVE document only — the profile conversions
            // above activated checkDoc, so re-activate origDoc first. Plain
            // copy(), not copy(true): Copy Merged is unavailable on a flattened
            // single-layer document, and origDoc IS flattened, so plain Copy of
            // the Background layer is the identical composite.
            app.activeDocument = origDoc;
            origDoc.selection.selectAll();
            origDoc.selection.copy();
            origDoc.close(SaveOptions.DONOTSAVECHANGES);

            app.activeDocument = checkDoc;
            checkDoc.paste();
            var diffLayer = checkDoc.activeLayer;
            diffLayer.name = "Original";
            diffLayer.blendMode = BlendMode.DIFFERENCE;
            checkDoc.flatten();

            // Amplify the (small) differences so out-of-gamut shifts become visible.
            // Stretch input 0-25 across the full output range. The previous (10,255,...)
            // only crushed deep shadows and left the near-black difference image invisible.
            checkDoc.activeLayer.adjustLevels(0, 25, 1.0, 0, 255);

            // Copy gamut warning to original doc (plain copy: checkDoc was
            // flattened above, and Copy Merged is unavailable on single-layer docs)
            checkDoc.selection.selectAll();
            checkDoc.selection.copy();
            checkDoc.close(SaveOptions.DONOTSAVECHANGES);

            app.activeDocument = doc;
            doc.paste();
            var warningLayer = doc.activeLayer;
            warningLayer.name = "Gamut Warning";
            warningLayer.blendMode = BlendMode.SCREEN;
            warningLayer.opacity = 60;

            alert("Gamut warning layer created.\nBright areas indicate colors that will shift in CMYK.\nToggle the 'Gamut Warning' layer to see affected areas.");
        }

        // Create CMYK preview
        if (doConvert) {
            var previewDoc = doc.duplicate(doc.name.replace(/\.[^.]+$/, "") + "_CMYK_Preview");
            previewDoc.flatten();
            previewDoc.convertProfile(targetProfile, Intent.RELATIVECOLORIMETRIC, true, true);
            alert("CMYK preview created as separate document:\n" + previewDoc.name +
                  "\nProfile: " + targetProfile);
        }

    } catch (e) {
        alert("Error: " + e.message + "\nLine: " + e.line);
    } finally {
        app.preferences.rulerUnits = savedUnits;
        app.displayDialogs = savedDialogMode;
    }
})();
