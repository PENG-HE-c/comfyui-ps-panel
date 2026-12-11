/*
 * CreateMaskFromSelection.jsx
 * Creates various types of masks from the current selection.
 * Supports layer masks, vector masks, and clipping masks.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;
    var _savedRU = app.preferences.rulerUnits;

    var dlg = new Window("dialog", "Create Mask from Selection");

    var typePanel = dlg.add("panel", undefined, "Mask Type");
    typePanel.orientation = "column";
    typePanel.alignChildren = ["left", "center"];
    var layerMask = typePanel.add("radiobutton", undefined, "Layer Mask (reveal selection)");
    var layerMaskHide = typePanel.add("radiobutton", undefined, "Layer Mask (hide selection)");
    var alphaChannel = typePanel.add("radiobutton", undefined, "Alpha Channel");
    var quickMask = typePanel.add("radiobutton", undefined, "Quick Mask Mode");
    layerMask.value = true;

    var optPanel = dlg.add("panel", undefined, "Options");
    optPanel.orientation = "column";
    optPanel.alignChildren = ["left", "center"];
    var refineGrp = optPanel.add("group");
    refineGrp.add("statictext", undefined, "Feather before masking (px):");
    var refineField = refineGrp.add("edittext", undefined, "0");
    refineField.characters = 6;

    var channelName = optPanel.add("group");
    channelName.add("statictext", undefined, "Alpha channel name:");
    var chanNameField = channelName.add("edittext", undefined, "Selection Mask");
    chanNameField.characters = 20;

    var buttons = dlg.add("group");
    buttons.add("button", undefined, "Create", { name: "ok" });
    buttons.add("button", undefined, "Cancel", { name: "cancel" });

    if (dlg.show() !== 1) return;

    app.preferences.rulerUnits = Units.PIXELS;
    try {
    // Check for selection
    var selBounds;
    try {
        selBounds = doc.selection.bounds;
    } catch (e) {
        alert("No active selection. Please make a selection first.");
        return;
    }

    var featherAmt = parseFloat(refineField.text);
    if (isNaN(featherAmt)) featherAmt = 0;
    if (featherAmt > 0) {
        doc.selection.feather(featherAmt);
    }

    if (layerMask.value) {
        // Reveal selection layer mask
        if (doc.activeLayer.isBackgroundLayer) { alert("Cannot add a layer mask to the Background layer. Convert it to a normal layer first."); return; }
        if (layerHasUserMask()) { alert("The active layer already has a layer mask (adjustment and fill layers always do). Select a layer without a mask."); return; }
        createLayerMask(true);
        alert("Layer mask created (reveal selection).");
    } else if (layerMaskHide.value) {
        // Hide selection layer mask
        if (doc.activeLayer.isBackgroundLayer) { alert("Cannot add a layer mask to the Background layer. Convert it to a normal layer first."); return; }
        if (layerHasUserMask()) { alert("The active layer already has a layer mask (adjustment and fill layers always do). Select a layer without a mask."); return; }
        // Mask creation consumes the selection, so invert-mask-invert would throw;
        // HdSl hides the selection directly.
        createLayerMask(false);
        alert("Layer mask created (hide selection).");
    } else if (alphaChannel.value) {
        var newChan = doc.channels.add();
        newChan.name = chanNameField.text;
        newChan.kind = ChannelType.SELECTEDAREA;
        doc.selection.store(newChan);
        alert("Alpha channel '" + newChan.name + "' created.");
    } else if (quickMask.value) {
        // Intentionally leaves Quick Mask mode ON so the user can refine the mask by painting.
        doc.quickMaskMode = true;
        alert("Entered Quick Mask mode.");
    }
    } finally {
        app.preferences.rulerUnits = _savedRU;
    }

    function createLayerMask(reveal) {
        var desc = new ActionDescriptor();
        desc.putClass(app.charIDToTypeID("Nw  "), app.charIDToTypeID("Chnl"));
        var ref = new ActionReference();
        ref.putEnumerated(app.charIDToTypeID("Chnl"), app.charIDToTypeID("Chnl"), app.charIDToTypeID("Msk "));
        desc.putReference(app.charIDToTypeID("At  "), ref);
        desc.putEnumerated(
            app.charIDToTypeID("Usng"),
            app.charIDToTypeID("UsrM"),
            reveal ? app.charIDToTypeID("RvlS") : app.charIDToTypeID("HdSl")
        );
        app.executeAction(app.charIDToTypeID("Mk  "), desc, DialogModes.NO);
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
})();
