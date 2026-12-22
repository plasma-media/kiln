package app.kiln.logic;

/**
 * Ported from Mozilla Rhino's {@code org.mozilla.javascript.dtoa.DoubleFormatter}
 * (commit {@code 24ff6229c145e61dba66c9d4743b1dca17c75158}), adapted to avoid
 * {@code java.lang.Math.multiplyHigh} (API 31+) for Android {@code minSdk = 28}
 * compatibility and to format ECMAScript {@code Number::toString} directly without
 * Rhino's MPL-2.0 {@code Decimal} class.
 *
 * <p>Original copyright and license header from {@code DoubleFormatter.java}:
 *
 * <p>Copyright 2018-2020 Raffaello Giulietti
 *
 * <p>Permission is hereby granted, free of charge, to any person obtaining a copy of this software
 * and associated documentation files (the "Software"), to deal in the Software without restriction,
 * including without limitation the rights to use, copy, modify, merge, publish, distribute,
 * sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * <p>The above copyright notice and this permission notice shall be included in all copies or
 * substantial portions of the Software.
 *
 * <p>THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING
 * BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
 * NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
 * DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
 */
final class DoubleFormatter {
    /*
    For full details about this code see the following references:

    [1] Giulietti, "The Schubfach way to render doubles",
        https://drive.google.com/open?id=1luHhyQF9zKlM8yJ1nebU0OgVYhfC6CBN

    [2] IEEE Computer Society, "IEEE Standard for Floating-Point Arithmetic"

    [3] Bouvier & Zimmermann, "Division-Free Binary-to-Decimal Conversion"
     */

    // The precision in bits.
    static final int P = 53;

    // Exponent width in bits.
    private static final int W = (Double.SIZE - 1) - (P - 1);

    // Minimum value of the exponent: -(2^(W-1)) - P + 3.
    static final int Q_MIN = (-1 << (W - 1)) - P + 3;

    // Threshold to detect tiny values, as in section 8.1.1 of [1].
    static final long C_TINY = 3;

    // Minimum value of the significand of a normal value: 2^(P-1).
    private static final long C_MIN = 1L << (P - 1);

    // Mask to extract the biased exponent.
    private static final int BQ_MASK = (1 << W) - 1;

    // Mask to extract the fraction bits.
    private static final long T_MASK = (1L << (P - 1)) - 1;

    // Used in rop().
    private static final long MASK_63 = (1L << 63) - 1;

    private DoubleFormatter() {}

    /**
     * Convert a double to String as defined in the "Number::toString" operation in ECMAScript
     * (radix 10). Handles any double including NaN, +/-Infinity, and +/-0.0.
     */
    static String toString(double v) {
        long bits = Double.doubleToRawLongBits(v);
        long t = bits & T_MASK;
        int bq = (int) (bits >>> (P - 1)) & BQ_MASK;
        if (bq < BQ_MASK) {
            if (bq == 0 && t == 0) {
                return "0";
            }
            return toDecimalImpl(bits, t, bq);
        }
        if (t != 0) {
            return "NaN";
        }
        return bits > 0 ? "Infinity" : "-Infinity";
    }

    private static String toDecimalImpl(long bits, long t, int bq) {
        boolean negative = bits < 0;
        if (bq != 0) {
            // Normal value. Here mq = -q.
            int mq = -Q_MIN + 1 - bq;
            long c = C_MIN | t;
            // The fast path discussed in section 8.2 of [1].
            if (0 < mq && mq < P) {
                long f = c >> mq;
                if (f << mq == c) {
                    return formatEcmaScript(f, 0, negative);
                }
            }
            return toDecimalFull(-mq, c, 0, negative);
        }
        // Subnormal value (t != 0).
        return t < C_TINY
                ? toDecimalFull(Q_MIN, 10 * t, -1, negative)
                : toDecimalFull(Q_MIN, t, 0, negative);
    }

    private static String toDecimalFull(int q, long c, int dk, boolean negative) {
        int out = (int) c & 0x1;
        long cb = c << 2;
        long cbr = cb + 2;
        long cbl;
        int k;
        if (c != C_MIN || q == Q_MIN) {
            // regular spacing
            cbl = cb - 2;
            k = MathUtils.flog10pow2(q);
        } else {
            // irregular spacing
            cbl = cb - 1;
            k = MathUtils.flog10threeQuartersPow2(q);
        }
        int h = q + MathUtils.flog2pow10(-k) + 2;

        // g1 and g0 are as in section 9.9.3 of [1], so g = g1 2^63 + g0.
        long g1 = MathUtils.g1(k);
        long g0 = MathUtils.g0(k);

        long vb = rop(g1, g0, cb << h);
        long vbl = rop(g1, g0, cbl << h);
        long vbr = rop(g1, g0, cbr << h);

        long s = vb >> 2;
        if (s >= 100) {
            long sp10 = 10 * multiplyHigh(s, 115_292_150_460_684_698L << 4);
            long tp10 = sp10 + 10;
            boolean upin = vbl + out <= sp10 << 2;
            boolean wpin = (tp10 << 2) + out <= vbr;
            if (upin != wpin) {
                return formatEcmaScript(upin ? sp10 : tp10, k, negative);
            }
        } else {
            /*
            Only the smallest subnormals get here, with two digits. ECMAScript
            wants as few digits as possible, so try one digit less as above,
            picking the closest (or even) one when both are in Rv.
             */
            long sp10 = s - s % 10;
            long tp10 = sp10 + 10;
            boolean upin = vbl + out <= sp10 << 2;
            boolean wpin = (tp10 << 2) + out <= vbr;
            if (upin || wpin) {
                long cmp = vb - ((sp10 + tp10) << 1);
                boolean up = upin && (!wpin || cmp < 0 || (cmp == 0 && ((sp10 / 10) & 0x1) == 0));
                return formatEcmaScript(up ? sp10 : tp10, k + dk, negative);
            }
        }

        long t = s + 1;
        boolean uin = vbl + out <= s << 2;
        boolean win = (t << 2) + out <= vbr;
        if (uin != win) {
            return formatEcmaScript(uin ? s : t, k + dk, negative);
        }
        long cmp = vb - ((s + t) << 1);
        return formatEcmaScript(cmp < 0 || (cmp == 0 && (s & 0x1) == 0) ? s : t, k + dk, negative);
    }

    /*
    Computes rop(cp g 2^(-127)), where g = g1 2^63 + g0.
    See section 9.10 and figure 5 of [1].
     */
    private static long rop(long g1, long g0, long cp) {
        long x1 = multiplyHigh(g0, cp);
        long y0 = g1 * cp;
        long y1 = multiplyHigh(g1, cp);
        long z = (y0 >>> 1) + x1;
        long vbp = y1 + (z >>> 63);
        return vbp | (((z & MASK_63) + MASK_63) >>> 63);
    }

    /**
     * Pure-Java signed 64x64 -> high 64 bits multiplication, equivalent to
     * {@code java.lang.Math.multiplyHigh(long, long)} and safe on Android API 28+.
     */
    static long multiplyHigh(long x, long y) {
        long x1 = x >> 32;
        long x2 = x & 0xFFFF_FFFFL;
        long y1 = y >> 32;
        long y2 = y & 0xFFFF_FFFFL;
        long z2 = x2 * y2;
        long t = x1 * y2 + (z2 >>> 32);
        long z1 = (t & 0xFFFF_FFFFL) + x2 * y1;
        long z0 = t >> 32;
        return x1 * y1 + z0 + (z1 >> 32);
    }

    /**
     * Format {@code (-1)^negative * digits * 10^exp} per ECMAScript Number::toString (radix 10).
     */
    private static String formatEcmaScript(long digits, int exp, boolean negative) {
        while (digits % 10L == 0L) {
            digits /= 10L;
            exp++;
        }

        char[] dBuf = new char[20];
        int k = 0;
        long d = digits;
        while (d > 0L) {
            long q = d / 10L;
            dBuf[k++] = (char) ('0' + (d - q * 10L));
            d = q;
        }
        for (int i = 0, j = k - 1; i < j; i++, j--) {
            char tmp = dBuf[i];
            dBuf[i] = dBuf[j];
            dBuf[j] = tmp;
        }

        int n = exp + k;
        int e = n - 1;
        char[] out = new char[32];
        int pos = 0;
        if (negative) {
            out[pos++] = '-';
        }

        if (e >= -6 && e <= 20) {
            if (k <= n) {
                System.arraycopy(dBuf, 0, out, pos, k);
                pos += k;
                for (int i = k; i < n; i++) {
                    out[pos++] = '0';
                }
            } else if (n > 0) {
                System.arraycopy(dBuf, 0, out, pos, n);
                pos += n;
                out[pos++] = '.';
                System.arraycopy(dBuf, n, out, pos, k - n);
                pos += k - n;
            } else {
                out[pos++] = '0';
                out[pos++] = '.';
                for (int i = 0; i < -n; i++) {
                    out[pos++] = '0';
                }
                System.arraycopy(dBuf, 0, out, pos, k);
                pos += k;
            }
        } else {
            out[pos++] = dBuf[0];
            if (k > 1) {
                out[pos++] = '.';
                System.arraycopy(dBuf, 1, out, pos, k - 1);
                pos += k - 1;
            }
            out[pos++] = 'e';
            int absE;
            if (e >= 0) {
                out[pos++] = '+';
                absE = e;
            } else {
                out[pos++] = '-';
                absE = -e;
            }
            if (absE >= 100) {
                int h = absE / 100;
                out[pos++] = (char) ('0' + h);
                absE -= h * 100;
                int t = absE / 10;
                out[pos++] = (char) ('0' + t);
                out[pos++] = (char) ('0' + (absE - t * 10));
            } else if (absE >= 10) {
                int t = absE / 10;
                out[pos++] = (char) ('0' + t);
                out[pos++] = (char) ('0' + (absE - t * 10));
            } else {
                out[pos++] = (char) ('0' + absE);
            }
        }
        return new String(out, 0, pos);
    }
}
