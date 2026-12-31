//! # BLS12-381 Signature Aggregation Verifier (Soroban Protocol 22 Host Crypto)
//!
//! Verifies aggregated BLS12-381 signatures and Proof-of-Possession (PoP)
//! using Soroban Protocol 22's native `env.crypto().bls12_381()` host functions
//! (CAP-0059), while accepting standard IETF/Zcash compressed points
//! (48-byte G1 signatures/PoPs and 96-byte G2 public keys).

use soroban_sdk::{
    crypto::bls12_381::{G1Affine, G2Affine},
    vec, Bytes, BytesN, Env,
};

/// Domain separation tag for BLS signatures (G1).
const DST_SIG: &[u8] = b"BLS_SIG_BLS12381G1_XMD:SHA-256_SSWU_RO_NUL_";
/// Domain separation tag for Proof-of-Possession (PoP).
const DST_POP: &[u8] = b"BLS_POP_BLS12381G1_XMD:SHA-256_SSWU_RO_POP_";

/// Uncompressed G2 generator point (192 bytes: `be(X_c1) || be(X_c0) || be(Y_c1) || be(Y_c0)`).
const G2_GENERATOR_UNCOMPRESSED: [u8; 192] = [
    0x13, 0xe0, 0x2b, 0x60, 0x52, 0x71, 0x9f, 0x60, 0x7d, 0xac, 0xd3, 0xa0, 0x88, 0x27, 0x4f, 0x65,
    0x59, 0x6b, 0xd0, 0xd0, 0x99, 0x20, 0xb6, 0x1a, 0xb5, 0xda, 0x61, 0xbb, 0xdc, 0x7f, 0x50, 0x49,
    0x33, 0x4c, 0xf1, 0x12, 0x13, 0x94, 0x5d, 0x57, 0xe5, 0xac, 0x7d, 0x05, 0x5d, 0x04, 0x2b, 0x7e,
    0x02, 0x4a, 0xa2, 0xb2, 0xf0, 0x8f, 0x0a, 0x91, 0x26, 0x08, 0x05, 0x27, 0x2d, 0xc5, 0x10, 0x51,
    0xc6, 0xe4, 0x7a, 0xd4, 0xfa, 0x40, 0x3b, 0x02, 0xb4, 0x51, 0x0b, 0x64, 0x7a, 0xe3, 0xd1, 0x77,
    0x0b, 0xac, 0x03, 0x26, 0xa8, 0x05, 0xbb, 0xef, 0xd4, 0x80, 0x56, 0xc8, 0xc1, 0x21, 0xbd, 0xb8,
    0x06, 0x06, 0xc4, 0xa0, 0x2e, 0xa7, 0x34, 0xcc, 0x32, 0xac, 0xd2, 0xb0, 0x2b, 0xc2, 0x8b, 0x99,
    0xcb, 0x3e, 0x28, 0x7e, 0x85, 0xa7, 0x63, 0xaf, 0x26, 0x74, 0x92, 0xab, 0x57, 0x2e, 0x99, 0xab,
    0x3f, 0x37, 0x0d, 0x27, 0x5c, 0xec, 0x1d, 0xa1, 0xaa, 0xa9, 0x07, 0x5f, 0xf0, 0x5f, 0x79, 0xbe,
    0x0c, 0xe5, 0xd5, 0x27, 0x72, 0x7d, 0x6e, 0x11, 0x8c, 0xc9, 0xcd, 0xc6, 0xda, 0x2e, 0x35, 0x1a,
    0xad, 0xfd, 0x9b, 0xaa, 0x8c, 0xbd, 0xd3, 0xa7, 0x6d, 0x42, 0x9a, 0x69, 0x51, 0x60, 0xd1, 0x2c,
    0x92, 0x3a, 0xc9, 0xcc, 0x3b, 0xac, 0xa2, 0x89, 0xe1, 0x93, 0x54, 0x86, 0x08, 0xb8, 0x28, 0x01,
];

// ─────────────────────────────────────────────────────────────────────────────
// BLS12-381 Base Field Fp (381-bit prime, 6 × u64 little-endian limbs)
// Used strictly for compressed <-> uncompressed point serialization.
// ─────────────────────────────────────────────────────────────────────────────

const P: [u64; 6] = [
    0xb9feffffffffaaab,
    0x1eabfffeb153ffff,
    0x6730d2a0f6b0f624,
    0x64774b84f38512bf,
    0x4b1ba7b6434bacd7,
    0x1a0111ea397fe69a,
];

const P_PRIME: u64 = 0x89f3fffcfffcfffd;

const R_MOD_P: Fp = Fp([
    0x760900000002fffd,
    0xebf4000bc40c0002,
    0x5f48985753c758ba,
    0x77ce585370525745,
    0x5c071a97a256ec6d,
    0x15f65ec3fa80e493,
]);

const R2_MOD_P: Fp = Fp([
    0xf4df1f341c341746,
    0x0a76e6a609d104f1,
    0x8de5476c4c95b6d5,
    0x67eb88a9939d83c0,
    0x9a793e85b519952d,
    0x11988fe592cae3aa,
]);

const P_PLUS_1_DIV_4: [u64; 6] = [
    0xee7fbfffffffeaab,
    0x07aaffffac54ffff,
    0xd9cc34a83dac3d89,
    0xd91dd2e13ce144af,
    0x92c6e9ed90d2eb35,
    0x0680447a8e5ff9a6,
];

const P_MINUS_2: [u64; 6] = [
    0xb9feffffffffaaa9,
    0x1eabfffeb153ffff,
    0x6730d2a0f6b0f624,
    0x64774b84f38512bf,
    0x4b1ba7b6434bacd7,
    0x1a0111ea397fe69a,
];

/// `(p + 1) / 2` — threshold for `lexicographically_largest` (`y > (p - 1) / 2`).
const HALF_P_PLUS_ONE: [u64; 6] = [
    0xdcff7fffffffd556,
    0x0f55ffff58a9ffff,
    0xb39869507b587b12,
    0xb23ba5c279c2895f,
    0x258dd3db21a5d66b,
    0x0d0088f51cbff34d,
];

#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
struct Fp([u64; 6]);

#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
struct Fp2 {
    c0: Fp,
    c1: Fp,
}

fn limbs_lt(a: &[u64; 6], b: &[u64; 6]) -> bool {
    let mut i = 6;
    while i > 0 {
        i -= 1;
        if a[i] < b[i] {
            return true;
        }
        if a[i] > b[i] {
            return false;
        }
    }
    false
}

fn limbs_ge(a: &[u64; 6], b: &[u64; 6]) -> bool {
    !limbs_lt(a, b)
}

#[inline(always)]
fn adc(a: u64, b: u64, carry: u64) -> (u64, u64) {
    let ret = (a as u128) + (b as u128) + (carry as u128);
    (ret as u64, (ret >> 64) as u64)
}

#[inline(always)]
fn sbb(a: u64, b: u64, borrow: u64) -> (u64, u64) {
    let ret = (a as u128).wrapping_sub((b as u128) + ((borrow >> 63) as u128));
    (ret as u64, (ret >> 64) as u64)
}

#[inline(always)]
fn mac(a: u64, b: u64, c: u64, carry: u64) -> (u64, u64) {
    let ret = (a as u128) + ((b as u128) * (c as u128)) + (carry as u128);
    (ret as u64, (ret >> 64) as u64)
}

impl Fp {
    const ZERO: Self = Fp([0; 6]);

    fn is_zero(self) -> bool {
        self.0 == [0; 6]
    }

    fn from_be_bytes(bytes: &[u8; 48]) -> Option<Self> {
        let mut limbs = [0u64; 6];
        for (i, limb) in limbs.iter_mut().enumerate() {
            let start = (5 - i) * 8;
            let mut chunk = [0u8; 8];
            chunk.copy_from_slice(&bytes[start..start + 8]);
            *limb = u64::from_be_bytes(chunk);
        }
        if !limbs_lt(&limbs, &P) {
            return None;
        }
        Some(Self::mont_mul(Fp(limbs), R2_MOD_P))
    }

    fn to_raw_limbs(self) -> [u64; 6] {
        Self::mont_mul(self, Fp([1, 0, 0, 0, 0, 0])).0
    }

    fn to_be_bytes(self) -> [u8; 48] {
        let raw = self.to_raw_limbs();
        let mut out = [0u8; 48];
        for (i, limb) in raw.iter().enumerate() {
            let start = (5 - i) * 8;
            out[start..start + 8].copy_from_slice(&limb.to_be_bytes());
        }
        out
    }

    fn lexicographically_largest(self) -> bool {
        let raw = self.to_raw_limbs();
        limbs_ge(&raw, &HALF_P_PLUS_ONE)
    }

    fn add(self, rhs: Self) -> Self {
        let mut d = [0u64; 6];
        let mut carry = 0u64;
        for (i, slot) in d.iter_mut().enumerate() {
            let (val, c) = adc(self.0[i], rhs.0[i], carry);
            *slot = val;
            carry = c;
        }
        if carry != 0 || limbs_ge(&d, &P) {
            let mut borrow = 0u64;
            for (slot, &p_limb) in d.iter_mut().zip(P.iter()) {
                let (val, b) = sbb(*slot, p_limb, borrow);
                *slot = val;
                borrow = b;
            }
        }
        Fp(d)
    }

    fn sub(self, rhs: Self) -> Self {
        let mut d = [0u64; 6];
        let mut borrow = 0u64;
        for (i, slot) in d.iter_mut().enumerate() {
            let (val, b) = sbb(self.0[i], rhs.0[i], borrow);
            *slot = val;
            borrow = b;
        }
        if borrow != 0 {
            let mut carry = 0u64;
            for (slot, &p_limb) in d.iter_mut().zip(P.iter()) {
                let (val, c) = adc(*slot, p_limb, carry);
                *slot = val;
                carry = c;
            }
        }
        Fp(d)
    }

    fn neg(self) -> Self {
        if self.is_zero() {
            Self::ZERO
        } else {
            Fp(P).sub(self)
        }
    }

    fn mont_mul(a: Self, b: Self) -> Self {
        let mut t = [0u64; 12];
        for i in 0..6 {
            let mut carry = 0u64;
            for j in 0..6 {
                let (val, c) = mac(t[i + j], a.0[i], b.0[j], carry);
                t[i + j] = val;
                carry = c;
            }
            t[i + 6] = carry;
        }

        let mut meta_carry = 0u64;
        for i in 0..6 {
            let m = t[i].wrapping_mul(P_PRIME);
            let mut carry = 0u64;
            for j in 0..6 {
                let (val, c) = mac(t[i + j], m, P[j], carry);
                t[i + j] = val;
                carry = c;
            }
            let (val, c1) = adc(t[i + 6], meta_carry, carry);
            t[i + 6] = val;
            meta_carry = c1;
        }

        let mut res = [t[6], t[7], t[8], t[9], t[10], t[11]];
        if meta_carry != 0 || limbs_ge(&res, &P) {
            let mut borrow = 0u64;
            for i in 0..6 {
                let (val, b) = sbb(res[i], P[i], borrow);
                res[i] = val;
                borrow = b;
            }
        }
        Fp(res)
    }

    fn mul(self, rhs: Self) -> Self {
        Self::mont_mul(self, rhs)
    }

    fn square(self) -> Self {
        self.mul(self)
    }

    fn pow(self, exp: &[u64; 6]) -> Self {
        let mut res = R_MOD_P;
        let mut i = 6;
        while i > 0 {
            i -= 1;
            let limb = exp[i];
            let mut bit = 64;
            while bit > 0 {
                bit -= 1;
                res = res.square();
                if (limb >> bit) & 1 == 1 {
                    res = res.mul(self);
                }
            }
        }
        res
    }

    fn sqrt(self) -> Option<Self> {
        let root = self.pow(&P_PLUS_1_DIV_4);
        if root.square() == self {
            Some(root)
        } else {
            None
        }
    }

    fn invert(self) -> Option<Self> {
        if self.is_zero() {
            None
        } else {
            Some(self.pow(&P_MINUS_2))
        }
    }

    fn from_u64(v: u64) -> Self {
        Self::mont_mul(Fp([v, 0, 0, 0, 0, 0]), R2_MOD_P)
    }
}

impl Fp2 {
    fn add(self, rhs: Self) -> Self {
        Fp2 {
            c0: self.c0.add(rhs.c0),
            c1: self.c1.add(rhs.c1),
        }
    }

    fn neg(self) -> Self {
        Fp2 {
            c0: self.c0.neg(),
            c1: self.c1.neg(),
        }
    }

    fn mul(self, rhs: Self) -> Self {
        let aa = self.c0.mul(rhs.c0);
        let bb = self.c1.mul(rhs.c1);
        let c0 = aa.sub(bb);
        let c1 = self.c0.add(self.c1).mul(rhs.c0.add(rhs.c1)).sub(aa).sub(bb);
        Fp2 { c0, c1 }
    }

    fn square(self) -> Self {
        self.mul(self)
    }

    fn lexicographically_largest(self) -> bool {
        self.c1.lexicographically_largest()
            || (self.c1.is_zero() && self.c0.lexicographically_largest())
    }

    fn sqrt(self) -> Option<Self> {
        if self.c1.is_zero() {
            if let Some(y0) = self.c0.sqrt() {
                return Some(Fp2 {
                    c0: y0,
                    c1: Fp::ZERO,
                });
            }
            if let Some(y1) = self.c0.neg().sqrt() {
                return Some(Fp2 {
                    c0: Fp::ZERO,
                    c1: y1,
                });
            }
            return None;
        }

        let inv2 = Fp::mont_mul(Fp(HALF_P_PLUS_ONE), R2_MOD_P);
        let alpha = self.c0.square().add(self.c1.square());
        let gamma = alpha.sqrt()?;

        let mut delta = self.c0.add(gamma).mul(inv2);
        let x0 = match delta.sqrt() {
            Some(r) => r,
            None => {
                delta = self.c0.sub(gamma).mul(inv2);
                delta.sqrt()?
            }
        };

        let two_x0_inv = x0.add(x0).invert()?;
        let x1 = self.c1.mul(two_x0_inv);
        let cand = Fp2 { c0: x0, c1: x1 };
        if cand.square() == self {
            Some(cand)
        } else {
            None
        }
    }
}

fn decompress_g1(env: &Env, compressed: &[u8; 48]) -> Option<G1Affine> {
    let flags = compressed[0] >> 5;
    if (flags & 0b100) == 0 {
        return None;
    }
    let is_infinity = (flags & 0b010) != 0;
    let sort_flag = (flags & 0b001) != 0;

    if is_infinity {
        if sort_flag || (compressed[0] & 0x1f) != 0 || compressed[1..].iter().any(|&b| b != 0) {
            return None;
        }
        let mut raw = [0u8; 96];
        raw[0] = 0x40;
        return Some(G1Affine::from_bytes(BytesN::from_array(env, &raw)));
    }

    let mut x_bytes = *compressed;
    x_bytes[0] &= 0x1f;
    let x = Fp::from_be_bytes(&x_bytes)?;

    // Curve equation: y^2 = x^3 + 4
    let rhs = x.square().mul(x).add(Fp::from_u64(4));
    let mut y = rhs.sqrt()?;
    if y.lexicographically_largest() != sort_flag {
        y = y.neg();
    }

    let mut raw = [0u8; 96];
    raw[0..48].copy_from_slice(&x_bytes);
    raw[48..96].copy_from_slice(&y.to_be_bytes());

    let point = G1Affine::from_bytes(BytesN::from_array(env, &raw));
    if !point.is_in_subgroup() {
        return None;
    }
    Some(point)
}

fn decompress_g2(env: &Env, compressed: &[u8; 96]) -> Option<G2Affine> {
    let flags = compressed[0] >> 5;
    if (flags & 0b100) == 0 {
        return None;
    }
    let is_infinity = (flags & 0b010) != 0;
    let sort_flag = (flags & 0b001) != 0;

    if is_infinity {
        if sort_flag || (compressed[0] & 0x1f) != 0 || compressed[1..].iter().any(|&b| b != 0) {
            return None;
        }
        let mut raw = [0u8; 192];
        raw[0] = 0x40;
        return Some(G2Affine::from_bytes(BytesN::from_array(env, &raw)));
    }

    let mut x_c1_bytes = [0u8; 48];
    let mut x_c0_bytes = [0u8; 48];
    x_c1_bytes.copy_from_slice(&compressed[0..48]);
    x_c0_bytes.copy_from_slice(&compressed[48..96]);
    x_c1_bytes[0] &= 0x1f;

    let x = Fp2 {
        c0: Fp::from_be_bytes(&x_c0_bytes)?,
        c1: Fp::from_be_bytes(&x_c1_bytes)?,
    };

    // Twist equation: y^2 = x^3 + 4(1 + u)
    let four = Fp::from_u64(4);
    let b_twist = Fp2 { c0: four, c1: four };
    let rhs = x.square().mul(x).add(b_twist);
    let mut y = rhs.sqrt()?;
    if y.lexicographically_largest() != sort_flag {
        y = y.neg();
    }

    let mut raw = [0u8; 192];
    raw[0..48].copy_from_slice(&x_c1_bytes);
    raw[48..96].copy_from_slice(&x_c0_bytes);
    raw[96..144].copy_from_slice(&y.c1.to_be_bytes());
    raw[144..192].copy_from_slice(&y.c0.to_be_bytes());

    let point = G2Affine::from_bytes(BytesN::from_array(env, &raw));
    if !point.is_in_subgroup() {
        return None;
    }
    Some(point)
}

fn compress_g2(point: &G2Affine) -> Option<[u8; 96]> {
    let raw = point.to_bytes().to_array();
    if (raw[0] & 0x40) != 0 {
        let mut out = [0u8; 96];
        out[0] = 0xc0;
        return Some(out);
    }

    let mut y_c1_bytes = [0u8; 48];
    let mut y_c0_bytes = [0u8; 48];
    y_c1_bytes.copy_from_slice(&raw[96..144]);
    y_c0_bytes.copy_from_slice(&raw[144..192]);
    let y = Fp2 {
        c0: Fp::from_be_bytes(&y_c0_bytes)?,
        c1: Fp::from_be_bytes(&y_c1_bytes)?,
    };

    let mut out = [0u8; 96];
    out.copy_from_slice(&raw[0..96]);
    out[0] |= 0x80;
    if y.lexicographically_largest() {
        out[0] |= 0x20;
    }
    Some(out)
}

/// Verify an aggregated BLS signature against an aggregated public key.
///
/// Equation: `e(signature, -G2_generator) * e(H(message), aggregated_pk) == 1`
pub fn verify_aggregated(
    env: &Env,
    aggregated_sig_bytes: &[u8; 48],
    aggregated_pk_bytes: &[u8; 96],
    message: &[u8],
) -> bool {
    let sig = match decompress_g1(env, aggregated_sig_bytes) {
        Some(s) => s,
        None => return false,
    };
    let pk = match decompress_g2(env, aggregated_pk_bytes) {
        Some(p) => p,
        None => return false,
    };

    let bls = env.crypto().bls12_381();
    let msg_bytes = Bytes::from_slice(env, message);
    let dst_bytes = Bytes::from_slice(env, DST_SIG);
    let h_m = bls.hash_to_g1(&msg_bytes, &dst_bytes);

    let g2_gen = G2Affine::from_bytes(BytesN::from_array(env, &G2_GENERATOR_UNCOMPRESSED));
    let neg_g2_gen = -g2_gen;

    bls.pairing_check(vec![env, sig, h_m], vec![env, neg_g2_gen, pk])
}

/// Verify a Proof-of-Possession (PoP) for a public key.
///
/// Equation: `e(pop, -G2_generator) * e(H_pop(pk), pk) == 1`
pub fn verify_pop(env: &Env, pk_bytes: &[u8; 96], pop_bytes: &[u8; 48]) -> bool {
    let pk = match decompress_g2(env, pk_bytes) {
        Some(p) => p,
        None => return false,
    };
    let pop = match decompress_g1(env, pop_bytes) {
        Some(s) => s,
        None => return false,
    };

    let bls = env.crypto().bls12_381();
    let pk_msg = Bytes::from_slice(env, pk_bytes);
    let dst_bytes = Bytes::from_slice(env, DST_POP);
    let h_pk = bls.hash_to_g1(&pk_msg, &dst_bytes);

    let g2_gen = G2Affine::from_bytes(BytesN::from_array(env, &G2_GENERATOR_UNCOMPRESSED));
    let neg_g2_gen = -g2_gen;

    bls.pairing_check(vec![env, pop, h_pk], vec![env, neg_g2_gen, pk])
}

/// Aggregate a new public key into an existing aggregated key.
pub fn aggregate_pk(
    env: &Env,
    current_agg_pk_bytes: &[u8; 96],
    new_pk_bytes: &[u8; 96],
) -> Option<[u8; 96]> {
    let new_pk = decompress_g2(env, new_pk_bytes)?;
    if current_agg_pk_bytes == &[0u8; 96] {
        return compress_g2(&new_pk);
    }

    let current_agg = decompress_g2(env, current_agg_pk_bytes)?;
    let updated_agg = env.crypto().bls12_381().g2_checked_add(&current_agg, &new_pk)?;
    compress_g2(&updated_agg)
}
