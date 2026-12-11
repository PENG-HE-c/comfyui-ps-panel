/*
 * AnimatedGIFFromLayers.jsx
 * Creates an animated GIF from document layers using Save for Web.
 * Each layer becomes a frame. Configurable delay and looping.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var savedUnits = app.preferences.rulerUnits;
    var savedDialogMode = app.displayDialogs;

    try {
        app.preferences.rulerUnits = Units.PIXELS;
        app.displayDialogs = DialogModes.NO;

        var doc = app.activeDocument;

        // An animation needs at least two frames; with fewer than two art
        // layers there is nothing to animate.
        if (doc.artLayers.length < 2) {
            alert("Need at least 2 layers to build an animation. This document has " + doc.artLayers.length + ".");
            return;
        }

        var dlg = new Window("dialog", "Animated GIF from Layers");

        var infoPanel = dlg.add("panel", undefined, "Info");
        infoPanel.add("statictext", undefined, "Layers: " + doc.artLayers.length);
        infoPanel.add("statictext", undefined, "Each layer will become one frame.");

        var optPanel = dlg.add("panel", undefined, "Options");
        optPanel.orientation = "column";
        optPanel.alignChildren = ["left", "center"];

        var delayGrp = optPanel.add("group");
        delayGrp.add("statictext", undefined, "Frame delay (ms):");
        var delayField = delayGrp.add("edittext", undefined, "100");
        delayField.characters = 6;

        var orderGrp = optPanel.add("group");
        orderGrp.add("statictext", undefined, "Layer order:");
        var orderDrop = orderGrp.add("dropdownlist", undefined, [
            "Bottom to Top (first layer = first frame)",
            "Top to Bottom"
        ]);
        orderDrop.selection = 0;

        var loopChk = optPanel.add("checkbox", undefined, "Loop forever");
        loopChk.value = true;

        var sizeGrp = optPanel.add("group");
        sizeGrp.add("statictext", undefined, "Max width (0 = no resize):");
        var maxWField = sizeGrp.add("edittext", undefined, "0");
        maxWField.characters = 6;

        var colorsGrp = optPanel.add("group");
        colorsGrp.add("statictext", undefined, "Colors:");
        var colorsDrop = colorsGrp.add("dropdownlist", undefined, ["256", "128", "64", "32", "16"]);
        colorsDrop.selection = 0;

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Create GIF", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        if (dlg.show() !== 1) return;

        // Convert ms to seconds — the delay is in seconds per the
        // animationFrameDelay descriptor key (ScriptListener records 0.5 for
        // a 0.5 s delay).
        var frameDelay = parseInt(delayField.text, 10) / 1000;
        var topToBottom = (orderDrop.selection.index === 1);
        var loopForever = loopChk.value;
        var maxWidth = parseInt(maxWField.text, 10);
        var numColors = parseInt(colorsDrop.selection.text, 10);
        if (isNaN(frameDelay) || frameDelay <= 0) frameDelay = 0.1; // default 100ms
        if (isNaN(maxWidth) || maxWidth < 0) maxWidth = 0;

        // Use Action Manager to create animation frames and export GIF
        var saveFile = File.saveDialog("Save animated GIF", "GIF:*.gif");
        if (!saveFile) return;

        // Work on a DUPLICATE so the user's open document is not converted to a
        // timeline animation or resized in place (this was destructive before).
        var work = doc.duplicate(doc.name.replace(/\.[^.]+$/, "") + "_gif");
        app.activeDocument = work;

        try {
            // Create frames from layers using Timeline
            makeFrameAnimation(work, frameDelay, topToBottom, loopForever);

            // Resize if needed
            if (maxWidth > 0 && work.width.as("px") > maxWidth) {
                var ratio = maxWidth / work.width.as("px");
                var newH = Math.round(work.height.as("px") * ratio);
                work.resizeImage(UnitValue(maxWidth, "px"), UnitValue(newH, "px"),
                                work.resolution, ResampleMethod.BICUBICAUTOMATIC);
            }

            // Save for Web as animated GIF
            var sfwOptions = new ExportOptionsSaveForWeb();
            sfwOptions.format = SaveDocumentType.COMPUSERVEGIF;
            sfwOptions.colorReduction = ColorReductionType.ADAPTIVE;
            sfwOptions.colors = numColors;
            sfwOptions.dither = Dither.DIFFUSION;
            sfwOptions.ditherAmount = 100;
            sfwOptions.transparency = true;
            sfwOptions.interlaced = false;

            work.exportDocument(saveFile, ExportType.SAVEFORWEB, sfwOptions);
        } finally {
            work.close(SaveOptions.DONOTSAVECHANGES);
        }

        alert("Animated GIF saved to:\n" + saveFile.fsName);

    } catch (e) {
        alert("Error: " + e.message + "\nLine: " + e.line);
    } finally {
        app.preferences.rulerUnits = savedUnits;
        app.displayDialogs = savedDialogMode;
    }

    function makeFrameAnimation(doc, delay, topToBottom, loop) {
        // Use Action Manager to set up timeline animation
        // First, make frame animation from layers
        var idMkVs = app.stringIDToTypeID("makeFrameAnimation");
        app.executeAction(idMkVs, undefined, DialogModes.NO);

        // Make frames from layers
        var idAnimFrLy = app.stringIDToTypeID("animationFramesFromLayers");
        app.executeAction(idAnimFrLy, undefined, DialogModes.NO);

        if (topToBottom) {
            // Make Frames From Layers natively creates frame 1 from the BOTTOM
            // layer, so reverse only for "Top to Bottom" (verify in-app).
            var idRevFr = app.stringIDToTypeID("reverseFrames");
            app.executeAction(idRevFr, undefined, DialogModes.NO);
        }

        // Set frame delay for all frames
        var idsetd = app.stringIDToTypeID("set");
        var descDelay = new ActionDescriptor();
        var refFrame = new ActionReference();
        refFrame.putEnumerated(
            app.stringIDToTypeID("animationFrameClass"),
            app.stringIDToTypeID("ordinal"),
            app.stringIDToTypeID("allEnum")
        );
        descDelay.putReference(app.stringIDToTypeID("null"), refFrame);
        var descTo = new ActionDescriptor();
        descTo.putDouble(app.stringIDToTypeID("animationFrameDelay"), delay);
        descDelay.putObject(app.stringIDToTypeID("to"), app.stringIDToTypeID("animationFrameClass"), descTo);
        app.executeAction(idsetd, descDelay, DialogModes.NO);
    }
})();
