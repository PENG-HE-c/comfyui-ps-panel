/*
 * TextOutlineCreator.jsx
 * Creates an outline/stroke effect around text by duplicating,
 * expanding, and filling behind the original text.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;
    var savedUnits = app.preferences.rulerUnits;

    try {
        app.preferences.rulerUnits = Units.PIXELS;

        var activeLayer = doc.activeLayer;
        if (activeLayer.typename !== "ArtLayer" || activeLayer.kind !== LayerKind.TEXT) {
            alert("Select a text layer first.");
            return;
        }

        var dlg = new Window("dialog", "Text Outline Creator");

        var stylePanel = dlg.add("panel", undefined, "Outline Style");
        stylePanel.orientation = "column";
        stylePanel.alignChildren = ["left", "center"];

        var widthGrp = stylePanel.add("group");
        widthGrp.add("statictext", undefined, "Outline width (px):");
        var widthField = widthGrp.add("edittext", undefined, "3");
        widthField.characters = 6;

        var colorGrp = stylePanel.add("group");
        colorGrp.add("statictext", undefined, "Outline color:");
        var colorDrop = colorGrp.add("dropdownlist", undefined, [
            "Black", "White", "Red", "Blue", "Custom"
        ]);
        colorDrop.selection = 0;

        var rgbGrp = stylePanel.add("group");
        rgbGrp.add("statictext", undefined, "R:");
        var rField = rgbGrp.add("edittext", undefined, "0");
        rField.characters = 4;
        rgbGrp.add("statictext", undefined, "G:");
        var gField = rgbGrp.add("edittext", undefined, "0");
        gField.characters = 4;
        rgbGrp.add("statictext", undefined, "B:");
        var bField = rgbGrp.add("edittext", undefined, "0");
        bField.characters = 4;
        rgbGrp.enabled = false;

        colorDrop.onChange = function () { rgbGrp.enabled = (colorDrop.selection.index === 4); };

        var keepText = dlg.add("checkbox", undefined, "Keep original text layer editable");
        keepText.value = true;

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Create", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        if (dlg.show() !== 1) return;

        var outlineWidth = parseInt(widthField.text, 10);

        // Validate width before any layer is duplicated/rasterized
        if (isNaN(outlineWidth) || outlineWidth < 1) {
            alert("Outline width must be a number of at least 1 (px).");
            return;
        }

        var outlineColor = new SolidColor();

        switch (colorDrop.selection.index) {
            case 0: outlineColor.rgb.red = 0; outlineColor.rgb.green = 0; outlineColor.rgb.blue = 0; break;
            case 1: outlineColor.rgb.red = 255; outlineColor.rgb.green = 255; outlineColor.rgb.blue = 255; break;
            case 2: outlineColor.rgb.red = 255; outlineColor.rgb.green = 0; outlineColor.rgb.blue = 0; break;
            case 3: outlineColor.rgb.red = 0; outlineColor.rgb.green = 0; outlineColor.rgb.blue = 255; break;
            case 4:
                var rVal = parseInt(rField.text, 10);
                var gVal = parseInt(gField.text, 10);
                var bVal = parseInt(bField.text, 10);
                if (isNaN(rVal)) { rVal = 0; } if (rVal < 0) { rVal = 0; } if (rVal > 255) { rVal = 255; }
                if (isNaN(gVal)) { gVal = 0; } if (gVal < 0) { gVal = 0; } if (gVal > 255) { gVal = 255; }
                if (isNaN(bVal)) { bVal = 0; } if (bVal < 0) { bVal = 0; } if (bVal > 255) { bVal = 255; }
                outlineColor.rgb.red = rVal;
                outlineColor.rgb.green = gVal;
                outlineColor.rgb.blue = bVal;
                break;
        }

        // Duplicate text layer for outline
        var outlineLayer = activeLayer.duplicate();
        outlineLayer.name = activeLayer.name + " Outline";
        outlineLayer.rasterize(RasterizeType.TEXTCONTENTS);

        // Select layer transparency
        doc.activeLayer = outlineLayer;
        selectLayerTransparency();

        // Expand selection by outline width — but only if the transparency load
        // produced a non-empty selection. Reading selection.bounds throws when the
        // selection is empty (fully transparent layer). With no selection, fill()
        // would paint the ENTIRE layer, so bail out and clean up instead.
        var hasSelection = true;
        try {
            doc.selection.bounds;
        } catch (selErr) {
            hasSelection = false;
        }
        if (!hasSelection) {
            outlineLayer.remove();
            alert("The text layer has no opaque pixels; no outline was created.");
            return;
        }

        doc.selection.expand(UnitValue(outlineWidth, "px"));

        // Fill selection with outline color
        doc.selection.fill(outlineColor);
        doc.selection.deselect();

        // Move outline behind text
        outlineLayer.move(activeLayer, ElementPlacement.PLACEAFTER);

        if (!keepText.value) {
            activeLayer.rasterize(RasterizeType.TEXTCONTENTS);
            activeLayer.merge();
        }

        alert("Text outline created.");

    } catch (e) {
        alert("Error: " + e.message + "\nLine: " + e.line);
    } finally {
        app.preferences.rulerUnits = savedUnits;
    }

    function selectLayerTransparency() {
        var desc = new ActionDescriptor();
        var ref = new ActionReference();
        ref.putProperty(app.charIDToTypeID("Chnl"), app.charIDToTypeID("fsel"));
        desc.putReference(app.charIDToTypeID("null"), ref);
        var ref2 = new ActionReference();
        ref2.putEnumerated(
            app.charIDToTypeID("Chnl"),
            app.charIDToTypeID("Chnl"),
            app.charIDToTypeID("Trsp")
        );
        desc.putReference(app.charIDToTypeID("T   "), ref2);
        app.executeAction(app.charIDToTypeID("setd"), desc, DialogModes.NO);
    }
})();
