/*
 * HDRToneMapping.jsx
 * Simulates HDR tone mapping on a single image.
 * Uses multiple exposure layers with blend modes.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;
    var savedUnits = app.preferences.rulerUnits;

    try {
        app.preferences.rulerUnits = Units.PIXELS;

        var dlg = new Window("dialog", "HDR Tone Mapping");

        var presetPanel = dlg.add("panel", undefined, "Preset");
        var presetDrop = presetPanel.add("dropdownlist", undefined, [
            "Natural HDR",
            "Dramatic HDR",
            "Subtle (detail recovery)",
            "Grungy HDR",
            "Bright and Vivid"
        ]);
        presetDrop.selection = 0;

        var strengthGrp = dlg.add("group");
        strengthGrp.add("statictext", undefined, "Strength (%):");
        var strengthField = strengthGrp.add("edittext", undefined, "60");
        strengthField.characters = 5;

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Apply", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        if (dlg.show() !== 1) return;

        var presetIdx = presetDrop.selection.index;
        var strength = parseInt(strengthField.text, 10);
        if (isNaN(strength)) strength = 60;
        if (strength < 0) strength = 0;
        if (strength > 100) strength = 100;

        // Flatten is destructive — confirm BEFORE any mode conversion so that
        // answering "No" leaves the document untouched.
        if (doc.layers.length > 1 && !confirm("This flattens the document (existing layers are merged). Continue?")) {
            return;
        }

        // Bitmap cannot convert directly to RGB — hop through Grayscale first.
        if (doc.mode === DocumentMode.BITMAP) { doc.changeMode(ChangeMode.GRAYSCALE); }
        if (doc.mode !== DocumentMode.RGB) { doc.changeMode(ChangeMode.RGB); }
        doc.flatten();

        // Capture the single remaining art layer right after flatten rather than
        // assuming doc.artLayers[0] (index order can be surprising).
        var baseLayer = doc.activeLayer;
        baseLayer.name = "Original";

        // Create HDR group
        var hdrGroup = doc.layerSets.add();
        hdrGroup.name = "HDR Tone Map";
        hdrGroup.opacity = strength;

        switch (presetIdx) {
            case 0: // Natural
                // NOTE: These are GLOBAL self-blends (Screen brightens everything,
                // Multiply darkens everything) with no luminosity masking — they are
                // not true shadow/highlight recovery. Layer names reflect this.
                var dark = baseLayer.duplicate();
                dark.name = "Global Brighten (Screen)";
                dark.blendMode = BlendMode.SCREEN;
                dark.opacity = 40;
                dark.move(hdrGroup, ElementPlacement.PLACEATBEGINNING);

                var light = baseLayer.duplicate();
                light.name = "Global Darken (Multiply)";
                light.blendMode = BlendMode.MULTIPLY;
                light.opacity = 30;
                light.move(hdrGroup, ElementPlacement.PLACEATEND);

                var detail = baseLayer.duplicate();
                detail.name = "Detail Enhance";
                doc.activeLayer = detail;
                detail.applyHighPass(10);
                detail.blendMode = BlendMode.SOFTLIGHT;
                detail.opacity = 50;
                detail.move(hdrGroup, ElementPlacement.PLACEATBEGINNING);
                break;

            case 1: // Dramatic
                var screen1 = baseLayer.duplicate();
                screen1.name = "Lighten";
                screen1.blendMode = BlendMode.SCREEN;
                screen1.opacity = 50;
                screen1.move(hdrGroup, ElementPlacement.PLACEATBEGINNING);

                var mult1 = baseLayer.duplicate();
                mult1.name = "Darken";
                mult1.blendMode = BlendMode.MULTIPLY;
                mult1.opacity = 40;
                mult1.move(hdrGroup, ElementPlacement.PLACEATEND);

                var hp1 = baseLayer.duplicate();
                hp1.name = "Detail";
                doc.activeLayer = hp1;
                hp1.applyHighPass(15);
                hp1.blendMode = BlendMode.OVERLAY;
                hp1.opacity = 70;
                hp1.move(hdrGroup, ElementPlacement.PLACEATBEGINNING);
                break;

            case 2: // Subtle
                var sub1 = baseLayer.duplicate();
                sub1.name = "Shadow Fill";
                sub1.blendMode = BlendMode.SCREEN;
                sub1.opacity = 25;
                sub1.move(hdrGroup, ElementPlacement.PLACEATBEGINNING);

                var sub2 = baseLayer.duplicate();
                sub2.name = "Highlight Tame";
                sub2.blendMode = BlendMode.MULTIPLY;
                sub2.opacity = 15;
                sub2.move(hdrGroup, ElementPlacement.PLACEATEND);
                break;

            case 3: // Grungy
                var grunge1 = baseLayer.duplicate();
                grunge1.name = "Intense Detail";
                doc.activeLayer = grunge1;
                grunge1.applyHighPass(20);
                grunge1.blendMode = BlendMode.HARDLIGHT;
                grunge1.opacity = 60;
                grunge1.move(hdrGroup, ElementPlacement.PLACEATBEGINNING);

                var grunge2 = baseLayer.duplicate();
                grunge2.name = "Desaturate";
                doc.activeLayer = grunge2;
                grunge2.desaturate();
                grunge2.blendMode = BlendMode.SOFTLIGHT;
                grunge2.opacity = 30;
                grunge2.move(hdrGroup, ElementPlacement.PLACEATBEGINNING);
                break;

            case 4: // Bright and Vivid
                var vivid1 = baseLayer.duplicate();
                vivid1.name = "Brighten";
                vivid1.blendMode = BlendMode.SCREEN;
                vivid1.opacity = 35;
                vivid1.move(hdrGroup, ElementPlacement.PLACEATBEGINNING);

                var vivid2 = baseLayer.duplicate();
                vivid2.name = "Saturate";
                vivid2.blendMode = BlendMode.SOFTLIGHT;
                vivid2.opacity = 40;
                vivid2.move(hdrGroup, ElementPlacement.PLACEATBEGINNING);
                break;
        }

        alert("HDR tone mapping applied: " + presetDrop.selection.text + "\n" +
              "Adjust the 'HDR Tone Map' group opacity to control the effect.");

    } catch (e) {
        alert("Error: " + e.message);
    } finally {
        app.preferences.rulerUnits = savedUnits;
    }
})();
