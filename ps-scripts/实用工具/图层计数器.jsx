/*
 * LayerCounter.jsx
 * Quick layer statistics: counts by type, blend mode, and visibility.
 * One-click diagnostic for complex PSD files.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;
    var stats = {
        total: 0, visible: 0, hidden: 0, locked: 0,
        normal: 0, text: 0, smartObject: 0, adjustment: 0,
        solidFill: 0, groups: 0, background: 0,
        blendModes: {}
    };

    countLayers(doc, stats);

    var report = "Layer Statistics for: " + doc.name + "\n\n";
    report += "Total Layers: " + stats.total + "\n";
    report += "  Visible: " + stats.visible + "\n";
    report += "  Hidden: " + stats.hidden + "\n";
    report += "  Locked: " + stats.locked + "\n\n";
    report += "By Type:\n";
    report += "  Normal: " + stats.normal + "\n";
    report += "  Text: " + stats.text + "\n";
    report += "  Smart Objects: " + stats.smartObject + "\n";
    report += "  Adjustment: " + stats.adjustment + "\n";
    report += "  Fill (Solid/Gradient/Pattern): " + stats.solidFill + "\n";
    report += "  Groups: " + stats.groups + "\n";
    if (stats.background) report += "  Background: 1\n";

    var bmKeys = [];
    for (var bm in stats.blendModes) bmKeys.push(bm);
    if (bmKeys.length > 0) {
        report += "\nBy Blend Mode:\n";
        bmKeys.sort();
        for (var b = 0; b < bmKeys.length; b++) {
            report += "  " + bmKeys[b] + ": " + stats.blendModes[bmKeys[b]] + "\n";
        }
    }

    alert(report);

    function countLayers(container, stats) {
        for (var i = 0; i < container.layers.length; i++) {
            var lyr = container.layers[i];
            stats.total++;
            if (lyr.visible) stats.visible++; else stats.hidden++;
            try { if (lyr.allLocked) stats.locked++; } catch (eLock) {} // can throw on a Background layer

            var bmName = lyr.blendMode.toString().replace("BlendMode.", "");
            stats.blendModes[bmName] = (stats.blendModes[bmName] || 0) + 1;

            if (lyr.typename === "LayerSet") {
                stats.groups++;
                countLayers(lyr, stats);
            } else {
                if (lyr.isBackgroundLayer) stats.background++;
                else if (lyr.kind === LayerKind.TEXT) stats.text++;
                else if (lyr.kind === LayerKind.SMARTOBJECT) stats.smartObject++;
                else if (lyr.kind === LayerKind.SOLIDFILL ||
                         lyr.kind === LayerKind.GRADIENTFILL ||
                         lyr.kind === LayerKind.PATTERNFILL) stats.solidFill++;
                else if (isAdjustment(lyr)) stats.adjustment++;
                else stats.normal++;
            }
        }
    }

    function isAdjustment(layer) {
        var adj = [LayerKind.LEVELS, LayerKind.CURVES, LayerKind.COLORBALANCE,
                   LayerKind.BRIGHTNESSCONTRAST, LayerKind.HUESATURATION, LayerKind.CHANNELMIXER,
                   LayerKind.GRADIENTMAP, LayerKind.INVERSION, LayerKind.THRESHOLD,
                   LayerKind.POSTERIZE, LayerKind.PHOTOFILTER, LayerKind.EXPOSURE,
                   LayerKind.VIBRANCE, LayerKind.BLACKANDWHITE,
                   LayerKind.SELECTIVECOLOR, LayerKind.COLORLOOKUP];
        for (var i = 0; i < adj.length; i++) {
            if (layer.kind === adj[i]) return true;
        }
        return false;
    }
})();
