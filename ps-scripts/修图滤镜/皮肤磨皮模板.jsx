/*
 * SkinRetouchScaffold.jsx
 * Creates a complete non-destructive retouching layer stack:
 * healing, D&B, color correction, and final sharpening layers.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;

    if (doc.mode !== DocumentMode.RGB) {
        alert("Skin Retouch Scaffold requires an RGB document (50% gray layers are only neutral in RGB).");
        return;
    }

    var dlg = new Window("dialog", "Skin Retouch Scaffold");
    dlg.add("statictext", undefined, "Creates a complete retouching layer structure.");

    var optPanel = dlg.add("panel", undefined, "Include");
    optPanel.orientation = "column";
    optPanel.alignChildren = ["left", "center"];
    var healingChk = optPanel.add("checkbox", undefined, "Healing/Clone layer (empty, sample all)");
    healingChk.value = true;
    var dbChk = optPanel.add("checkbox", undefined, "Dodge & Burn layers");
    dbChk.value = true;
    var colorChk = optPanel.add("checkbox", undefined, "Color correction layer");
    colorChk.value = true;
    var contrastChk = optPanel.add("checkbox", undefined, "Contrast enhancement layer");
    contrastChk.value = true;
    var sharpenChk = optPanel.add("checkbox", undefined, "Output sharpening layer");
    sharpenChk.value = true;

    var buttons = dlg.add("group");
    buttons.add("button", undefined, "Create", { name: "ok" });
    buttons.add("button", undefined, "Cancel", { name: "cancel" });

    if (dlg.show() !== 1) return;

    try {

    var grayColor = new SolidColor();
    grayColor.rgb.red = 128; grayColor.rgb.green = 128; grayColor.rgb.blue = 128;

    // Create main retouching group
    var mainGroup = doc.layerSets.add();
    mainGroup.name = "Retouching";

    // layerSets.add() inserts at the TOP of the group, so create 01 first and
    // 05 last — the final top-to-bottom stack then reads 05, 04, 03, 02, 01.
    if (healingChk.value) {
        var healGroup = mainGroup.layerSets.add();
        healGroup.name = "01 - Healing";
        var healLayer = healGroup.artLayers.add();
        healLayer.name = "Spot Healing (sample all layers)";
        var cloneLayer = healGroup.artLayers.add();
        cloneLayer.name = "Clone Stamp (sample all layers)";
    }

    if (dbChk.value) {
        var dbGroup = mainGroup.layerSets.add();
        dbGroup.name = "02 - Dodge & Burn";

        var burnLayer = dbGroup.artLayers.add();
        burnLayer.name = "Burn (darken)";
        doc.activeLayer = burnLayer;
        doc.selection.selectAll();
        doc.selection.fill(grayColor);
        doc.selection.deselect();
        burnLayer.blendMode = BlendMode.SOFTLIGHT;

        var dodgeLayer = dbGroup.artLayers.add();
        dodgeLayer.name = "Dodge (lighten)";
        doc.activeLayer = dodgeLayer;
        doc.selection.selectAll();
        doc.selection.fill(grayColor);
        doc.selection.deselect();
        dodgeLayer.blendMode = BlendMode.SOFTLIGHT;
    }

    if (colorChk.value) {
        var colorGroup = mainGroup.layerSets.add();
        colorGroup.name = "03 - Color Correction";
        var colorLayer = colorGroup.artLayers.add();
        colorLayer.name = "Color Fix (empty, paint corrections)";
        colorLayer.blendMode = BlendMode.COLORBLEND;
    }

    if (contrastChk.value) {
        var contrastGroup = mainGroup.layerSets.add();
        contrastGroup.name = "04 - Contrast";
        var contrastLayer = contrastGroup.artLayers.add();
        contrastLayer.name = "Contrast (50% gray, Soft Light)";
        doc.activeLayer = contrastLayer;
        doc.selection.selectAll();
        doc.selection.fill(grayColor);
        doc.selection.deselect();
        contrastLayer.blendMode = BlendMode.SOFTLIGHT;
    }

    if (sharpenChk.value) {
        var sharpenGroup = mainGroup.layerSets.add();
        sharpenGroup.name = "05 - Output Sharpening";
        var sharpenNote = sharpenGroup.artLayers.add();
        sharpenNote.name = "Sharpen (stamp visible, apply USM)";
    }

    alert("Retouching scaffold created!\n\n" +
          "Workflow:\n" +
          "1. Healing: Use Healing Brush/Clone Stamp (Sample All Layers)\n" +
          "2. D&B: Paint white (dodge) or black (burn) at low opacity\n" +
          "3. Color: Paint color corrections in Color blend mode\n" +
          "4. Contrast: Paint to enhance local contrast\n" +
          "5. Sharpen: Stamp Visible, apply Unsharp Mask for output");

    } catch (e) {
        alert("Error building retouch scaffold: " + e.message + "\nThe layer stack may be partially built.");
    }
})();
