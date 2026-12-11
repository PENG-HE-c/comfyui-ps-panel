/*
 * MockupGenerator.jsx
 * Creates simple flat mockups by placing an image into the device
 * screen area as a re-editable Smart Object (scaled to fill the
 * screen rectangle; no perspective warp is applied).
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;
    var savedUnits = app.preferences.rulerUnits;
    var savedDialogMode = app.displayDialogs;

    try {
        app.preferences.rulerUnits = Units.PIXELS;
        app.displayDialogs = DialogModes.NO;

        var dlg = new Window("dialog", "Mockup Generator");

        var typePanel = dlg.add("panel", undefined, "Mockup Type");
        var typeDrop = typePanel.add("dropdownlist", undefined, [
            "Phone Screen (portrait)",
            "Laptop Screen",
            "Tablet (iPad)",
            "Desktop Monitor",
            "Business Card",
            "Poster / Frame"
        ]);
        typeDrop.selection = 0;

        var srcPanel = dlg.add("panel", undefined, "Design Image");
        srcPanel.orientation = "row";
        var srcField = srcPanel.add("edittext", undefined, "");
        srcField.characters = 35;
        var srcBtn = srcPanel.add("button", undefined, "Browse...");

        var bgPanel = dlg.add("panel", undefined, "Background");
        var bgDrop = bgPanel.add("dropdownlist", undefined, [
            "White", "Light Gray", "Dark Gray", "Black", "Gradient", "None"
        ]);
        bgDrop.selection = 1;

        var shadowChk = dlg.add("checkbox", undefined, "Add drop shadow");
        shadowChk.value = true;

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Generate", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        srcBtn.onClick = function () {
            var f = File.openDialog("Select design image");
            if (f) srcField.text = f.fsName;
        };

        if (dlg.show() !== 1) return;

        var designFile = new File(srcField.text);
        if (!designFile.exists) { alert("Design file not found."); return; }

        var mockupType = typeDrop.selection.index;
        var bgType = bgDrop.selection.index;
        var addShadow = shadowChk.value;

        // Mockup dimensions
        var configs = [
            { w: 1200, h: 2400, screenW: 380, screenH: 820, name: "Phone Mockup" },
            { w: 2800, h: 1800, screenW: 1400, screenH: 900, name: "Laptop Mockup" },
            { w: 2048, h: 2732, screenW: 1668, screenH: 2388, name: "Tablet Mockup" },
            { w: 2560, h: 1600, screenW: 1920, screenH: 1080, name: "Monitor Mockup" },
            { w: 1400, h: 900, screenW: 1050, screenH: 600, name: "Business Card Mockup" },
            { w: 2000, h: 2600, screenW: 1400, screenH: 2000, name: "Poster Mockup" }
        ];

        var cfg = configs[mockupType];

        // Create mockup document
        var mockupDoc = app.documents.add(
            UnitValue(cfg.w, "px"), UnitValue(cfg.h, "px"),
            72, cfg.name, NewDocumentMode.RGB, DocumentFill.TRANSPARENT
        );

        // Add background
        var bgLayer = mockupDoc.artLayers.add();
        bgLayer.name = "Background";
        bgLayer.move(mockupDoc, ElementPlacement.PLACEATEND);
        mockupDoc.activeLayer = bgLayer;
        mockupDoc.selection.selectAll();

        var bgColor = new SolidColor();
        switch (bgType) {
            case 0: bgColor.rgb.red = 255; bgColor.rgb.green = 255; bgColor.rgb.blue = 255; break;
            case 1: bgColor.rgb.red = 230; bgColor.rgb.green = 230; bgColor.rgb.blue = 230; break;
            case 2: bgColor.rgb.red = 60; bgColor.rgb.green = 60; bgColor.rgb.blue = 60; break;
            case 3: bgColor.rgb.red = 20; bgColor.rgb.green = 20; bgColor.rgb.blue = 20; break;
            case 4: bgColor.rgb.red = 240; bgColor.rgb.green = 240; bgColor.rgb.blue = 245; break;
            case 5: break;
        }
        if (bgType !== 5) {
            mockupDoc.selection.fill(bgColor);
        }
        mockupDoc.selection.deselect();

        // Create device frame
        var frameLayer = mockupDoc.artLayers.add();
        frameLayer.name = "Device Frame";
        mockupDoc.activeLayer = frameLayer;

        var frameMargin = 30;
        var fx = (cfg.w - cfg.screenW) / 2 - frameMargin;
        var fy = (cfg.h - cfg.screenH) / 2 - frameMargin;
        var fw = cfg.screenW + frameMargin * 2;
        var fh = cfg.screenH + frameMargin * 2;

        var frameRegion = [[fx, fy], [fx + fw, fy], [fx + fw, fy + fh], [fx, fy + fh]];
        mockupDoc.selection.select(frameRegion);
        var frameColor = new SolidColor();
        frameColor.rgb.red = 40; frameColor.rgb.green = 40; frameColor.rgb.blue = 45;
        mockupDoc.selection.fill(frameColor);

        // Round the corners visually
        mockupDoc.selection.smooth(20);
        mockupDoc.selection.invert();
        mockupDoc.selection.clear();
        mockupDoc.selection.deselect();

        // Place the design as a re-editable Smart Object.
        // Using the "placedLayer" (Place) action embeds the file as a Smart Object
        // so the design stays re-editable (double-click to edit the source),
        // unlike the previous flat copy/paste raster layer.
        app.activeDocument = mockupDoc;
        placeAsSmartObject(designFile);
        var designLayer = mockupDoc.activeLayer;
        designLayer.name = "Design";

        // Size and position the design to the SCREEN rectangle (cfg.screenW x
        // cfg.screenH), NOT the larger frame opening, so the device bezel reads as
        // a clean border and no frame-colored ring shows around the artwork.
        // The screen rectangle is centered in the document (the frame is drawn
        // centered with an equal margin on all sides).
        var sx = (cfg.w - cfg.screenW) / 2;        // screen left
        var sy = (cfg.h - cfg.screenH) / 2;        // screen top
        var sCenterX = sx + cfg.screenW / 2;       // screen center X
        var sCenterY = sy + cfg.screenH / 2;       // screen center Y

        // Scale the placed Smart Object so its bounds match the screen rectangle.
        var pb = designLayer.bounds;
        var curW = pb[2].as("px") - pb[0].as("px");
        var curH = pb[3].as("px") - pb[1].as("px");
        if (curW > 0 && curH > 0) {
            var scaleX = (cfg.screenW / curW) * 100;
            var scaleY = (cfg.screenH / curH) * 100;
            designLayer.resize(scaleX, scaleY, AnchorPosition.MIDDLECENTER);
        }

        // Re-center to the screen rectangle after scaling.
        var dBounds = designLayer.bounds;
        var dCenterX = (dBounds[0].as("px") + dBounds[2].as("px")) / 2;
        var dCenterY = (dBounds[1].as("px") + dBounds[3].as("px")) / 2;
        designLayer.translate(UnitValue(sCenterX - dCenterX, "px"),
                              UnitValue(sCenterY - dCenterY, "px"));

        // NOTE: This places the design as a flat (axis-aligned) rectangle filling
        // the screen area. A true perspective / corner-pin warp to the device
        // screen is intentionally NOT applied: the device frames here are simple
        // generated rounded rectangles with no known screen-corner coordinates, so
        // there is nothing to pin the four corners to. To add real perspective,
        // supply the four screen-corner points for each mockup config and apply a
        // corner-pin transform (Edit > Perspective Warp / the "Wrp " transform
        // descriptor) to the Smart Object using those corners.

        // Add shadow if requested (on the device frame, so the device casts
        // the shadow — not the design inside the screen).
        if (addShadow) {
            mockupDoc.activeLayer = frameLayer;
            addDropShadow();
            mockupDoc.activeLayer = designLayer;
        }

        alert("Mockup generated: " + cfg.name);

    } catch (e) {
        alert("Error: " + e.message + "\nLine: " + e.line);
    } finally {
        app.preferences.rulerUnits = savedUnits;
        app.displayDialogs = savedDialogMode;
    }

    // Place a file into the active document as an embedded Smart Object via the
    // "placedLayer" Place action. The new Smart Object becomes the active layer.
    function placeAsSmartObject(theFile) {
        var desc = new ActionDescriptor();
        desc.putPath(app.charIDToTypeID("null"), theFile);
        desc.putEnumerated(app.charIDToTypeID("FTcs"),
                           app.charIDToTypeID("QCSt"),
                           app.charIDToTypeID("Qcsa")); // place at center
        app.executeAction(app.charIDToTypeID("Plc "), desc, DialogModes.NO);
    }

    function addDropShadow() {
        var desc = new ActionDescriptor();
        var ref = new ActionReference();
        // The reference must target the layer-effects PROPERTY of the layer,
        // not the layer itself — "setd" with a Lefx value throws otherwise.
        ref.putProperty(app.charIDToTypeID("Prpr"), app.charIDToTypeID("Lefx"));
        ref.putEnumerated(app.charIDToTypeID("Lyr "), app.charIDToTypeID("Ordn"), app.charIDToTypeID("Trgt"));
        desc.putReference(app.charIDToTypeID("null"), ref);

        var fxDesc = new ActionDescriptor();
        fxDesc.putUnitDouble(app.charIDToTypeID("Scl "), app.charIDToTypeID("#Prc"), 100);
        var shadowDesc = new ActionDescriptor();
        shadowDesc.putBoolean(app.stringIDToTypeID("enabled"), true);
        shadowDesc.putEnumerated(app.charIDToTypeID("Md  "), app.charIDToTypeID("BlnM"), app.charIDToTypeID("Mltp"));

        var colorDesc = new ActionDescriptor();
        colorDesc.putDouble(app.charIDToTypeID("Rd  "), 0);
        colorDesc.putDouble(app.charIDToTypeID("Grn "), 0);
        colorDesc.putDouble(app.charIDToTypeID("Bl  "), 0);
        shadowDesc.putObject(app.charIDToTypeID("Clr "), app.charIDToTypeID("RGBC"), colorDesc);

        shadowDesc.putUnitDouble(app.charIDToTypeID("Opct"), app.charIDToTypeID("#Prc"), 40);
        shadowDesc.putBoolean(app.charIDToTypeID("uglg"), true);
        shadowDesc.putUnitDouble(app.charIDToTypeID("lagl"), app.charIDToTypeID("#Ang"), 135);
        shadowDesc.putUnitDouble(app.charIDToTypeID("Dstn"), app.charIDToTypeID("#Pxl"), 15);
        shadowDesc.putUnitDouble(app.charIDToTypeID("blur"), app.charIDToTypeID("#Pxl"), 30);

        fxDesc.putObject(app.charIDToTypeID("DrSh"), app.charIDToTypeID("DrSh"), shadowDesc);
        desc.putObject(app.charIDToTypeID("T   "), app.charIDToTypeID("Lefx"), fxDesc);

        app.executeAction(app.charIDToTypeID("setd"), desc, DialogModes.NO);
    }
})();
