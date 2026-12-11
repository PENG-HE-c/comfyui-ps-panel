/*
 * ConvertPointToParagraph.jsx
 * Converts point text layers to paragraph text (or vice versa).
 * Preserves text content and basic formatting.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;
    var savedUnits = app.preferences.rulerUnits;

    try {
        app.preferences.rulerUnits = Units.PIXELS;

        var dlg = new Window("dialog", "Convert Text Type");

        var dirPanel = dlg.add("panel", undefined, "Conversion Direction");
        var toParaRadio = dirPanel.add("radiobutton", undefined, "Point Text \u2192 Paragraph Text");
        var toPointRadio = dirPanel.add("radiobutton", undefined, "Paragraph Text \u2192 Point Text");
        toParaRadio.value = true;

        var sizePanel = dlg.add("panel", undefined, "Paragraph Box Size (for Point \u2192 Paragraph)");
        sizePanel.orientation = "row";
        sizePanel.add("statictext", undefined, "Width:");
        var widthField = sizePanel.add("edittext", undefined, "300");
        widthField.characters = 6;
        sizePanel.add("statictext", undefined, "Height:");
        var heightField = sizePanel.add("edittext", undefined, "200");
        heightField.characters = 6;
        sizePanel.add("statictext", undefined, "px");

        var scopePanel = dlg.add("panel", undefined, "Scope");
        var activeOnly = scopePanel.add("radiobutton", undefined, "Active layer only");
        var allText = scopePanel.add("radiobutton", undefined, "All text layers");
        activeOnly.value = true;

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Convert", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        if (dlg.show() !== 1) return;

        var toParagraph = toParaRadio.value;
        var boxW = parseInt(widthField.text, 10);
        var boxH = parseInt(heightField.text, 10);
        var convertAll = allText.value;

        if (toParagraph && (isNaN(boxW) || isNaN(boxH) || boxW <= 0 || boxH <= 0)) {
            alert("Enter a valid paragraph box width and height (px).");
            return;
        }

        var textLayers = [];
        if (convertAll) {
            gatherTextLayers(doc, textLayers);
        } else if (doc.activeLayer.typename === "ArtLayer" && doc.activeLayer.kind === LayerKind.TEXT) {
            textLayers.push(doc.activeLayer);
        } else {
            alert("Active layer is not a text layer.");
            return;
        }

        // Text edits can change the active layer as a side effect; restore it in finally.
        var origActive = doc.activeLayer;
        var converted = 0;
        for (var i = 0; i < textLayers.length; i++) {
            try {
                var ti = textLayers[i].textItem;
                if (toParagraph && ti.kind === TextType.POINTTEXT) {
                    // Set kind FIRST, then the box size — width/height are only
                    // writable on paragraph text.
                    ti.kind = TextType.PARAGRAPHTEXT;
                    ti.width = UnitValue(boxW, "px");
                    ti.height = UnitValue(boxH, "px");
                    // Re-fetch the textItem and confirm the conversion took effect
                    // before counting it.
                    if (textLayers[i].textItem.kind === TextType.PARAGRAPHTEXT) {
                        converted++;
                    }
                } else if (!toParagraph && ti.kind === TextType.PARAGRAPHTEXT) {
                    ti.kind = TextType.POINTTEXT;
                    if (ti.kind === TextType.POINTTEXT) {
                        converted++;
                    }
                }
            } catch (err) {
                // skip
            }
        }

        alert("Converted " + converted + " text layers.");

    } catch (e) {
        alert("Error: " + e.message + "\nLine: " + e.line);
    } finally {
        try { if (origActive) doc.activeLayer = origActive; } catch (eRestore) {}
        app.preferences.rulerUnits = savedUnits;
    }

    function gatherTextLayers(container, result) {
        for (var i = 0; i < container.layers.length; i++) {
            var lyr = container.layers[i];
            if (lyr.typename === "ArtLayer" && lyr.kind === LayerKind.TEXT) {
                result.push(lyr);
            } else if (lyr.typename === "LayerSet") {
                gatherTextLayers(lyr, result);
            }
        }
    }
})();
