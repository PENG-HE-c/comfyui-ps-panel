/*
 * ChannelBasedSelection.jsx
 * Creates selections using individual channels or luminosity masks.
 * Essential for advanced compositing and retouching.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;
    var _savedRU = app.preferences.rulerUnits;

    var dlg = new Window("dialog", "Channel-Based Selection");

    var typePanel = dlg.add("panel", undefined, "Selection Type");
    typePanel.orientation = "column";
    typePanel.alignChildren = ["left", "center"];

    var typeDrop = typePanel.add("dropdownlist", undefined, [
        "Luminosity (Lights)",
        "Luminosity (Darks)",
        "Luminosity (Midtones)",
        "Red Channel",
        "Green Channel",
        "Blue Channel",
        "Custom Alpha Channel"
    ]);
    typeDrop.selection = 0;

    var alphaPanel = dlg.add("panel", undefined, "Alpha Channel");
    var alphaNames = [];
    for (var i = 0; i < doc.channels.length; i++) {
        if (doc.channels[i].kind !== ChannelType.COMPONENT) {
            alphaNames.push(doc.channels[i].name);
        }
    }
    if (alphaNames.length === 0) alphaNames.push("(no alpha channels)");
    var alphaDrop = alphaPanel.add("dropdownlist", undefined, alphaNames);
    alphaDrop.selection = 0;
    alphaPanel.enabled = false;

    typeDrop.onChange = function () {
        alphaPanel.enabled = (typeDrop.selection.index === 6);
    };

    var modPanel = dlg.add("panel", undefined, "Refine");
    modPanel.orientation = "column";
    modPanel.alignChildren = ["left", "center"];
    var featherGrp = modPanel.add("group");
    featherGrp.add("statictext", undefined, "Feather (px):");
    var featherField = featherGrp.add("edittext", undefined, "0");
    featherField.characters = 6;

    var invertChk = modPanel.add("checkbox", undefined, "Invert selection");
    invertChk.value = false;

    var actionPanel = dlg.add("panel", undefined, "Action");
    var actionDrop = actionPanel.add("dropdownlist", undefined, [
        "Create selection",
        "Create as alpha channel",
        "Apply as layer mask"
    ]);
    actionDrop.selection = 0;

    var buttons = dlg.add("group");
    buttons.add("button", undefined, "Create", { name: "ok" });
    buttons.add("button", undefined, "Cancel", { name: "cancel" });

    if (dlg.show() !== 1) return;

    app.preferences.rulerUnits = Units.PIXELS;
    try {
    var selType = typeDrop.selection.index;
    var feather = parseInt(featherField.text, 10);
    if (isNaN(feather) || feather < 0) feather = 0;
    var shouldInvert = invertChk.value;
    var action = actionDrop.selection.index;

    if ((selType === 3 || selType === 4 || selType === 5) && doc.mode !== DocumentMode.RGB) {
        alert("Red/Green/Blue channel selection requires an RGB document.");
        return;
    }
    if (selType <= 2 && (doc.mode === DocumentMode.INDEXEDCOLOR || doc.mode === DocumentMode.BITMAP)) {
        alert("Luminosity selection is not available in Indexed or Bitmap documents. Convert the document mode first.");
        return;
    }
    if (selType === 6 && (alphaNames.length === 0 || alphaNames[0] === "(no alpha channels)")) {
        alert("This document has no alpha channels.");
        return;
    }

    // Channel loads (Cmps / by-index) fail with "Set is not currently available"
    // when a mask channel is targeted — e.g. an adjustment layer is the active
    // layer. Target the composite channels first.
    try { doc.activeChannels = doc.componentChannels; } catch (eCh) {}

    switch (selType) {
        case 0: // Luminosity lights
            selectLuminosity("lights");
            break;
        case 1: // Luminosity darks
            selectLuminosity("darks");
            break;
        case 2: // Luminosity midtones
            selectLuminosity("midtones");
            break;
        case 3: // Red
            selectChannel(0);
            break;
        case 4: // Green
            selectChannel(1);
            break;
        case 5: // Blue
            selectChannel(2);
            break;
        case 6: // Custom alpha
            selectAlphaChannel(alphaNames[alphaDrop.selection.index]);
            break;
    }

    // Refine
    if (feather > 0) {
        try { doc.selection.feather(feather); } catch (e) {}
    }
    if (shouldInvert) {
        try { doc.selection.invert(); } catch (e) {}
    }

    // Verify a non-empty selection BEFORE the action: applying a layer mask
    // consumes the selection, so checking afterwards would misreport success.
    var selectionProduced = true;
    try {
        var _selBounds = doc.selection.bounds;
    } catch (eSel) {
        selectionProduced = false;
    }
    if (!selectionProduced) {
        alert("No selection was produced (the chosen channel/luminosity range may be empty).");
        return;
    }

    // Action
    if (action === 1) {
        var newChan = doc.channels.add();
        newChan.name = typeDrop.selection.text + " Mask";
        newChan.kind = ChannelType.SELECTEDAREA; // so the stored selection isn't interpreted as a masked area
        doc.selection.store(newChan);
    } else if (action === 2) {
        if (doc.activeLayer.isBackgroundLayer) {
            alert("Cannot add a layer mask to the Background layer. Convert it to a normal layer first.");
            return;
        }
        if (layerHasUserMask()) {
            alert("The active layer already has a layer mask (adjustment and fill layers always do). Select a layer without a mask.");
            return;
        }
        var maskDesc = new ActionDescriptor();
        maskDesc.putClass(app.charIDToTypeID("Nw  "), app.charIDToTypeID("Chnl"));
        var maskRef = new ActionReference();
        maskRef.putEnumerated(app.charIDToTypeID("Chnl"), app.charIDToTypeID("Chnl"), app.charIDToTypeID("Msk "));
        maskDesc.putReference(app.charIDToTypeID("At  "), maskRef);
        maskDesc.putEnumerated(app.charIDToTypeID("Usng"), app.charIDToTypeID("UsrM"), app.charIDToTypeID("RvlS"));
        try {
            app.executeAction(app.charIDToTypeID("Mk  "), maskDesc, DialogModes.NO);
        } catch (eMk) {
            alert("Could not create the layer mask: " + eMk.message);
            return;
        }
    }

    alert("Channel-based selection created.");
    } finally {
        app.preferences.rulerUnits = _savedRU;
    }

    // The composite-channel enum is mode-specific: "Cmps" is NOT accepted for
    // selection loads (verified on Photoshop 27 — it throws "Set is not
    // currently available" even on a blank RGB document). The recorded enums
    // are RGB->"RGB ", CMYK->"CMYK", Grayscale/Duotone->"Blck", Lab->"Lab ".
    function compositeChannelID() {
        if (doc.mode === DocumentMode.CMYK) return app.charIDToTypeID("CMYK");
        if (doc.mode === DocumentMode.LAB) return app.charIDToTypeID("Lab ");
        if (doc.mode === DocumentMode.GRAYSCALE || doc.mode === DocumentMode.DUOTONE) return app.charIDToTypeID("Blck");
        return app.charIDToTypeID("RGB ");
    }

    function selectLuminosity(type) {
        // Load composite channel as selection (luminosity lights)
        var desc = new ActionDescriptor();
        var ref = new ActionReference();
        ref.putProperty(app.charIDToTypeID("Chnl"), app.charIDToTypeID("fsel"));
        desc.putReference(app.charIDToTypeID("null"), ref);
        var chanRef = new ActionReference();
        chanRef.putEnumerated(app.charIDToTypeID("Chnl"), app.charIDToTypeID("Chnl"), compositeChannelID());
        desc.putReference(app.charIDToTypeID("T   "), chanRef);
        app.executeAction(app.charIDToTypeID("setd"), desc, DialogModes.NO);

        if (type === "darks") {
            doc.selection.invert();
        } else if (type === "midtones") {
            // Midtones = intersection of lights and darks.
            // The composite was already loaded as the selection (lights) above.
            // Invert to get darks, then intersect with the composite (lights).
            doc.selection.invert();
            var midDesc = new ActionDescriptor();
            var midRef = new ActionReference();
            midRef.putProperty(app.charIDToTypeID("Chnl"), app.charIDToTypeID("fsel"));
            midDesc.putReference(app.charIDToTypeID("null"), midRef);
            var compRef = new ActionReference();
            compRef.putEnumerated(app.charIDToTypeID("Chnl"), app.charIDToTypeID("Chnl"), compositeChannelID());
            midDesc.putReference(app.charIDToTypeID("T   "), compRef);
            app.executeAction(app.charIDToTypeID("IntW"), midDesc, DialogModes.NO);
        }
    }

    function selectChannel(index) {
        var desc = new ActionDescriptor();
        var ref = new ActionReference();
        ref.putProperty(app.charIDToTypeID("Chnl"), app.charIDToTypeID("fsel"));
        desc.putReference(app.charIDToTypeID("null"), ref);
        var chanRef = new ActionReference();
        chanRef.putIndex(app.charIDToTypeID("Chnl"), index + 1);
        desc.putReference(app.charIDToTypeID("T   "), chanRef);
        app.executeAction(app.charIDToTypeID("setd"), desc, DialogModes.NO);
    }

    // "Mk " on a layer that already has a user mask throws "Make is not
    // currently available"; adjustment/fill layers always carry one.
    function layerHasUserMask() {
        try {
            var r = new ActionReference();
            r.putProperty(app.charIDToTypeID("Prpr"), app.stringIDToTypeID("hasUserMask"));
            r.putEnumerated(app.charIDToTypeID("Lyr "), app.charIDToTypeID("Ordn"), app.charIDToTypeID("Trgt"));
            return app.executeActionGet(r).getBoolean(app.stringIDToTypeID("hasUserMask"));
        } catch (e) { return false; }
    }

    function selectAlphaChannel(name) {
        for (var i = 0; i < doc.channels.length; i++) {
            if (doc.channels[i].name === name) {
                doc.selection.load(doc.channels[i]);
                return;
            }
        }
        alert("Alpha channel not found: " + name);
    }
})();
