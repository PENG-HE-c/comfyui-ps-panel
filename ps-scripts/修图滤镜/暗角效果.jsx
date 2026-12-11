/*
 * VignetteEffect.jsx
 * Adds a customizable vignette effect to the current document.
 * Non-destructive: creates a separate darkening layer.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;

    if (doc.mode !== DocumentMode.RGB) {
        alert("Vignette Effect requires an RGB document.");
        return;
    }

    var savedUnits = app.preferences.rulerUnits;

    try {
        app.preferences.rulerUnits = Units.PIXELS;

        var dlg = new Window("dialog", "Vignette Effect");

        var optPanel = dlg.add("panel", undefined, "Settings");
        optPanel.orientation = "column";
        optPanel.alignChildren = ["left", "center"];

        var strengthGrp = optPanel.add("group");
        strengthGrp.add("statictext", undefined, "Strength (%):");
        var strengthField = strengthGrp.add("edittext", undefined, "50");
        strengthField.characters = 5;

        var featherGrp = optPanel.add("group");
        featherGrp.add("statictext", undefined, "Feather (%):");
        var featherField = featherGrp.add("edittext", undefined, "30");
        featherField.characters = 5;

        var shapeGrp = optPanel.add("group");
        shapeGrp.add("statictext", undefined, "Shape:");
        var shapeDrop = shapeGrp.add("dropdownlist", undefined, ["Elliptical", "Circular", "Rectangular"]);
        shapeDrop.selection = 0;

        var colorGrp = optPanel.add("group");
        colorGrp.add("statictext", undefined, "Color:");
        var colorDrop = colorGrp.add("dropdownlist", undefined, ["Black (darken)", "White (lighten)", "Custom"]);
        colorDrop.selection = 0;

        var innerGrp = optPanel.add("group");
        innerGrp.add("statictext", undefined, "Inner radius (%):");
        var innerField = innerGrp.add("edittext", undefined, "50");
        innerField.characters = 5;

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Apply", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        if (dlg.show() !== 1) return;

        var strength = parseInt(strengthField.text, 10);
        var featherPct = parseInt(featherField.text, 10);
        var shapeIdx = shapeDrop.selection.index;
        var colorIdx = colorDrop.selection.index;
        var innerRadius = parseInt(innerField.text, 10);
        if (isNaN(strength) || strength < 0) strength = 50;
        if (strength > 100) strength = 100;
        if (isNaN(featherPct) || featherPct < 0) featherPct = 30;
        if (featherPct > 100) featherPct = 100;
        if (isNaN(innerRadius) || innerRadius <= 0) innerRadius = 50;
        if (innerRadius > 100) innerRadius = 100;

        var docW = doc.width.as("px");
        var docH = doc.height.as("px");
        var centerX = docW / 2;
        var centerY = docH / 2;
        var maxDim = Math.max(docW, docH);
        var featherPx = Math.round(maxDim * featherPct / 100);
        // selection.feather() accepts at most 1000px.
        if (featherPx > 1000) featherPx = 1000;

        // Create vignette layer
        var vigLayer = doc.artLayers.add();
        vigLayer.name = "Vignette";
        doc.activeLayer = vigLayer;

        // Fill with vignette color
        var vigColor = new SolidColor();
        if (colorIdx === 0) {
            vigColor.rgb.red = 0; vigColor.rgb.green = 0; vigColor.rgb.blue = 0;
        } else if (colorIdx === 1) {
            vigColor.rgb.red = 255; vigColor.rgb.green = 255; vigColor.rgb.blue = 255;
        } else {
            // Custom — use the current foreground color (was silently black)
            vigColor = app.foregroundColor;
        }

        doc.selection.selectAll();
        doc.selection.fill(vigColor);
        doc.selection.deselect();

        // Compute the inner (clear) region radii
        var radiusX, radiusY;
        if (shapeIdx === 1) { // Circular — equal radii based on the smaller dimension
            var rCirc = Math.min(docW, docH) * innerRadius / 100 / 2;
            radiusX = rCirc; radiusY = rCirc;
        } else { // Elliptical or Rectangular
            radiusX = docW * innerRadius / 100 / 2;
            radiusY = docH * innerRadius / 100 / 2;
        }

        var left = centerX - radiusX;
        var top = centerY - radiusY;
        var right = centerX + radiusX;
        var bottom = centerY + radiusY;

        if (shapeIdx === 2) {
            // Rectangular selection (polygon)
            var region = [[left, top], [right, top], [right, bottom], [left, bottom]];
            doc.selection.select(region);
        } else {
            // True elliptical/circular selection — the DOM select() only makes
            // polygons (a rectangle), so use an Action Manager ellipse marquee.
            selectEllipse(left, top, right, bottom);
        }

        // Feather once (was previously applied twice: in select() and again here).
        if (featherPx > 0) {
            doc.selection.feather(featherPx);
        }

        doc.selection.clear();
        doc.selection.deselect();

        vigLayer.opacity = strength;
        vigLayer.blendMode = (colorIdx === 1) ? BlendMode.SCREEN : BlendMode.MULTIPLY;

        alert("Vignette applied.\nAdjust the 'Vignette' layer opacity to fine-tune.");

    } catch (e) {
        alert("Error: " + e.message);
    } finally {
        app.preferences.rulerUnits = savedUnits;
    }

    // Make a true elliptical selection (DOM selection.select() only does polygons).
    function selectEllipse(l, t, r, b) {
        var desc = new ActionDescriptor();
        var ref = new ActionReference();
        ref.putProperty(app.charIDToTypeID("Chnl"), app.charIDToTypeID("fsel"));
        desc.putReference(app.charIDToTypeID("null"), ref);
        var elps = new ActionDescriptor();
        elps.putUnitDouble(app.charIDToTypeID("Top "), app.charIDToTypeID("#Pxl"), t);
        elps.putUnitDouble(app.charIDToTypeID("Left"), app.charIDToTypeID("#Pxl"), l);
        elps.putUnitDouble(app.charIDToTypeID("Btom"), app.charIDToTypeID("#Pxl"), b);
        elps.putUnitDouble(app.charIDToTypeID("Rght"), app.charIDToTypeID("#Pxl"), r);
        desc.putObject(app.charIDToTypeID("T   "), app.charIDToTypeID("Elps"), elps);
        desc.putBoolean(app.charIDToTypeID("AntA"), true);
        app.executeAction(app.charIDToTypeID("setd"), desc, DialogModes.NO);
    }
})();
