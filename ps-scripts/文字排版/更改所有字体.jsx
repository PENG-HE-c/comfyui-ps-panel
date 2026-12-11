/*
 * ChangeAllFonts.jsx
 * Changes the font on all text layers to a specified font.
 * Can filter by current font or apply to all text layers.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;

    // Collect text layers and their fonts
    var textLayers = [];
    var usedFonts = {};
    collectTextLayers(doc, textLayers, usedFonts);

    if (textLayers.length === 0) { alert("No text layers found."); return; }

    var fontList = [];
    for (var fontName in usedFonts) fontList.push(fontName);
    fontList.sort();

    var dlg = new Window("dialog", "Change All Fonts");

    var infoPanel = dlg.add("panel", undefined, "Document Info");
    infoPanel.add("statictext", undefined, "Text layers found: " + textLayers.length);
    infoPanel.add("statictext", undefined, "Unique fonts: " + fontList.length);

    var filterPanel = dlg.add("panel", undefined, "Filter");
    filterPanel.orientation = "column";
    filterPanel.alignChildren = ["left", "center"];
    var allFontsRadio = filterPanel.add("radiobutton", undefined, "Change ALL text layers");
    var specificFontRadio = filterPanel.add("radiobutton", undefined, "Only change specific font:");
    allFontsRadio.value = true;

    var fromGrp = filterPanel.add("group");
    fromGrp.add("statictext", undefined, "From:");
    var fromDrop = fromGrp.add("dropdownlist", undefined, fontList);
    if (fontList.length > 0) fromDrop.selection = 0;
    fromGrp.enabled = false;

    specificFontRadio.onClick = function () { fromGrp.enabled = true; };
    allFontsRadio.onClick = function () { fromGrp.enabled = false; };

    var toPanel = dlg.add("panel", undefined, "New Font");
    toPanel.orientation = "column";
    toPanel.alignChildren = ["left", "center"];
    toPanel.add("statictext", undefined, "Enter PostScript font name:");
    var fontField = toPanel.add("edittext", undefined, "ArialMT");
    fontField.characters = 30;
    toPanel.add("statictext", undefined, "Common fonts: ArialMT, Helvetica, TimesNewRomanPSMT,");
    toPanel.add("statictext", undefined, "CourierNewPSMT, Georgia, Verdana, TrebuchetMS");

    var sizePanel = dlg.add("panel", undefined, "Size (optional)");
    sizePanel.orientation = "row";
    var changeSizeChk = sizePanel.add("checkbox", undefined, "Change size to:");
    changeSizeChk.value = false;
    var sizeField = sizePanel.add("edittext", undefined, "12");
    sizeField.characters = 6;
    sizePanel.add("statictext", undefined, "pt");

    var buttons = dlg.add("group");
    buttons.add("button", undefined, "Apply", { name: "ok" });
    buttons.add("button", undefined, "Cancel", { name: "cancel" });

    if (dlg.show() !== 1) return;

    var targetFont = fontField.text;
    var filterSpecific = specificFontRadio.value;
    // An empty font list leaves the dropdown with no selection — reading
    // .selection.text would throw.
    if (filterSpecific && !fromDrop.selection) {
        alert("No source font available to filter by.");
        return;
    }
    var sourceFont = filterSpecific ? fromDrop.selection.text : null;
    var changeSize = changeSizeChk.value;
    var newSize = parseFloat(sizeField.text);

    // Verify the target font is installed (matched by PostScript name) before applying.
    var fontExists = false;
    for (var fi = 0; fi < app.fonts.length; fi++) {
        if (app.fonts[fi].postScriptName === targetFont) { fontExists = true; break; }
    }
    if (!fontExists) {
        alert("Font not found: \"" + targetFont + "\"\nEnter a valid PostScript font name.");
        return;
    }

    // Validate the size only when "change size" is enabled.
    if (changeSize && (isNaN(newSize) || newSize <= 0)) {
        alert("Size must be a number greater than 0.");
        return;
    }

    // Force POINTS for type units so UnitValue(newSize, "pt") is applied
    // consistently; save and restore the user's preference around the run.
    var savedTypeUnits = app.preferences.typeUnits;
    app.preferences.typeUnits = TypeUnits.POINTS;

    var changed = 0;
    try {
        for (var i = 0; i < textLayers.length; i++) {
            try {
                var textItem = textLayers[i].textItem;
                if (filterSpecific && textItem.font !== sourceFont) continue;

                textItem.font = targetFont;
                if (changeSize) textItem.size = UnitValue(newSize, "pt");
                changed++;
            } catch (err) {
                // Skip layers with mixed fonts or other issues
            }
        }
    } finally {
        app.preferences.typeUnits = savedTypeUnits;
    }

    alert("Changed font on " + changed + " text layers.");

    function collectTextLayers(container, layers, fonts) {
        for (var i = 0; i < container.layers.length; i++) {
            var lyr = container.layers[i];
            if (lyr.typename === "ArtLayer" && lyr.kind === LayerKind.TEXT) {
                layers.push(lyr);
                try { fonts[lyr.textItem.font] = true; } catch (e) { /* mixed fonts */ }
            } else if (lyr.typename === "LayerSet") {
                collectTextLayers(lyr, layers, fonts);
            }
        }
    }
})();
