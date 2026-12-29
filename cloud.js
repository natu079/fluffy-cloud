import Cairo from 'gi://cairo';

const CLOUD_SHAPES = [
    [20.0, 14.2, 12.2, 5.2],
    [12.2, 13.0, 4.8, 4.8],
    [17.0, 10.2, 5.6, 5.6],
    [23.2, 10.5, 5.3, 5.3],
    [27.8, 13.2, 4.4, 4.4],
];

function addCloudShapes(cr, grow) {
    for (const [cx, cy, rx, ry] of CLOUD_SHAPES) {
        cr.save();
        cr.translate(cx, cy);
        cr.scale(rx + grow, ry + grow);
        cr.newSubPath();
        cr.arc(0, 0, 1, 0, Math.PI * 2);
        cr.closePath();
        cr.restore();
    }
}

function addEllipse(cr, cx, cy, rx, ry) {
    cr.save();
    cr.translate(cx, cy);
    cr.scale(rx, ry);
    cr.newSubPath();
    cr.arc(0, 0, 1, 0, Math.PI * 2);
    cr.closePath();
    cr.restore();
}

function drawSparkle(cr, x, y, size, alpha) {
    cr.save();
    cr.translate(x, y);
    cr.setSourceRGBA(1.0, 0.90, 0.62, alpha);
    cr.newSubPath();
    cr.moveTo(0, -size);
    cr.lineTo(size * 0.28, -size * 0.28);
    cr.lineTo(size, 0);
    cr.lineTo(size * 0.28, size * 0.28);
    cr.lineTo(0, size);
    cr.lineTo(-size * 0.28, size * 0.28);
    cr.lineTo(-size, 0);
    cr.lineTo(-size * 0.28, -size * 0.28);
    cr.closePath();
    cr.fill();
    cr.restore();
}

function drawZ(cr, x, y, size, alpha) {
    cr.save();
    cr.setSourceRGBA(0.78, 0.89, 1.0, alpha);
    cr.setLineWidth(0.85);
    cr.setLineCap(Cairo.LineCap.ROUND);
    cr.setLineJoin(Cairo.LineJoin.ROUND);
    cr.moveTo(x - size, y - size);
    cr.lineTo(x + size, y - size);
    cr.lineTo(x - size, y + size);
    cr.lineTo(x + size, y + size);
    cr.stroke();
    cr.restore();
}

export function moodFor(energy) {
    if (energy < 0.15)
        return 'おひるね中';
    if (energy < 0.4)
        return 'のんびり';
    if (energy < 0.7)
        return 'ごきげん';
    return 'はりきり';
}

export function energyForCpu(cpu) {
    return Math.max(0, Math.min(1, (cpu - 0.06) / 0.5));
}

export function drawCloud(cr, width, height, state = {}) {
    const energy = Math.max(0, Math.min(1, state.energy ?? 0));
    const phase = state.phase ?? 0;
    const time = state.time ?? 0;
    const blink = Boolean(state.blink);

    const designWidth = 40;
    const designHeight = 24;
    const scale = Math.min(width / designWidth, height / designHeight);
    const offsetX = (width - designWidth * scale) / 2;
    const offsetY = (height - designHeight * scale) / 2;

    cr.save();
    cr.translate(offsetX, offsetY);
    cr.scale(scale, scale);

    const bob = Math.sin(phase) * (0.7 + energy * 1.3);
    const drift = Math.sin(phase * 0.5) * (0.25 + energy * 0.45);
    const pulse = Math.sin(phase * 2);
    const squash = (0.025 + energy * 0.035) * pulse;

    cr.save();
    cr.translate(20 + drift, 12.4 + bob);
    cr.scale(1 + squash, 1 - squash);
    cr.translate(-20, -12.4);

    // Soft outline + body
    cr.setSourceRGB(0.56, 0.70, 0.85);
    addCloudShapes(cr, 0.9);
    cr.fill();

    const body = new Cairo.LinearGradient(0, 4, 0, 21);
    body.addColorStopRGBA(0, 1, 1, 1, 1);
    body.addColorStopRGBA(1, 0.85, 0.929, 1, 1);
    cr.setSource(body);
    addCloudShapes(cr, 0);
    cr.fill();

    cr.setSourceRGBA(1, 1, 1, 0.55);
    addEllipse(cr, 14.6, 8.2, 2.4, 1.15);
    cr.fill();

    // Blush
    const blushAlpha = 0.45 + energy * 0.25;
    cr.setSourceRGBA(1.0, 0.62, 0.68, blushAlpha);
    addEllipse(cr, 14.3, 15.4, 1.7, 0.9);
    cr.fill();
    addEllipse(cr, 25.7, 15.4, 1.7, 0.9);
    cr.fill();

    // Eyes
    const closed = blink || energy < 0.12;
    const eyeY = 13.1;
    if (closed) {
        cr.setSourceRGB(0.20, 0.26, 0.36);
        cr.setLineWidth(1.1);
        cr.setLineCap(Cairo.LineCap.ROUND);
        for (const ex of [16.6, 23.4]) {
            cr.newSubPath();
            cr.arc(ex, eyeY + 0.2, 1.15, Math.PI * 0.15, Math.PI * 0.85);
            cr.stroke();
        }
    } else {
        const eyeOpen = 0.35 + energy * 0.65;
        const rx = 1.05;
        const ry = 1.0 + eyeOpen * 0.85;
        cr.setSourceRGB(0.20, 0.26, 0.36);
        addEllipse(cr, 16.6, eyeY, rx, ry);
        cr.fill();
        addEllipse(cr, 23.4, eyeY, rx, ry);
        cr.fill();
        if (energy > 0.2) {
            cr.setSourceRGBA(1, 1, 1, 0.9);
            addEllipse(cr, 16.25, eyeY - 0.45, 0.32, 0.32);
            cr.fill();
            addEllipse(cr, 23.05, eyeY - 0.45, 0.32, 0.32);
            cr.fill();
        }
    }

    // Mouth
    cr.setSourceRGB(0.20, 0.26, 0.36);
    if (energy > 0.68) {
        addEllipse(cr, 20, 15.7, 1.5, 1.15);
        cr.fill();
        cr.setSourceRGB(1.0, 0.62, 0.68);
        addEllipse(cr, 20, 16.05, 0.8, 0.45);
        cr.fill();
    } else {
        cr.setLineWidth(1.0);
        cr.setLineCap(Cairo.LineCap.ROUND);
        cr.newSubPath();
        cr.arc(20, 15.0, 1.7, Math.PI * 0.18, Math.PI * 0.82);
        cr.stroke();
    }

    cr.restore();

    // Sparkles when active
    if (energy > 0.42) {
        const strength = Math.min(1, (energy - 0.42) / 0.35);
        const spots = [
            [5.2, 6.2, 0.0],
            [34.4, 5.0, 1.8],
            [4.2, 17.2, 3.3],
            [35.6, 16.2, 4.7],
        ];
        for (const [x, y, offset] of spots) {
            const twinkle = Math.max(0, Math.sin(time * 3.2 + offset));
            if (twinkle > 0.08)
                drawSparkle(cr, x, y, 1.1 + twinkle * 0.7, strength * twinkle);
        }
    }

    // Floating zzz when sleepy
    if (energy < 0.2) {
        const alpha = ((0.2 - energy) / 0.2) *
            (0.55 + 0.25 * Math.sin(time * 2.0));
        drawZ(cr, 32.6, 6.5, 1.7, alpha);
        drawZ(cr, 35.0, 3.7, 1.15, alpha * 0.8);
    }

    cr.restore();
}
