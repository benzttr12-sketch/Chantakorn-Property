//! Preserve the Thai form's units. Store ten-thousandths until the wire boundary.
pub fn digits(s: &str) -> String {
    s.trim()
        .chars()
        .map(|c| match c {
            '๐'..='๙' => (b'0' + (c as u32 - '๐' as u32) as u8) as char,
            '０'..='９' => (b'0' + (c as u32 - '０' as u32) as u8) as char,
            _ => c,
        })
        .collect()
}

fn scaled(s: &str, places: u32) -> Option<u64> {
    let (int, frac) = match s.split_once('.') {
        Some((_, "")) => return None,
        Some(pair) => pair,
        None => (s, ""),
    };
    if int.is_empty() || frac.len() > places as usize || !frac.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let mut groups = int.split(',');
    let first = groups.next()?;
    if first.is_empty()
        || (int.contains(',') && first.len() > 3)
        || groups.any(|part| part.len() != 3)
        || !int.bytes().all(|b| b == b',' || b.is_ascii_digit())
    {
        return None;
    }
    let whole = int.replace(',', "").parse::<u64>().ok()?;
    let cents = if frac.is_empty() {
        0
    } else {
        frac.parse::<u64>().ok()?
    };
    whole
        .checked_mul(10u64.pow(places))?
        .checked_add(cents * 10u64.pow(places - frac.len() as u32))
}

pub fn price(raw: &str) -> Option<u64> {
    let raw = digits(raw);
    let raw = raw.strip_prefix('฿').unwrap_or(&raw).trim();
    let raw = raw.strip_suffix("บาท").unwrap_or(raw).trim();
    let baht = if let Some(millions) = raw.strip_suffix("ล้าน") {
        scaled(millions.trim(), 6)?
    } else {
        let value = scaled(raw, 2)?;
        if value % 100 != 0 {
            return None;
        }
        value / 100
    };
    (1..=1_000_000_000_000).contains(&baht).then_some(baht)
}

pub fn land(rai: &str, ngan: &str, wah: &str) -> Result<Option<f64>, &'static str> {
    if [rai, ngan, wah].iter().all(|s| s.trim().is_empty()) {
        return Ok(None);
    }
    let field = |s: &str, units: &[&str], places| {
        if s.trim().is_empty() {
            return Some(0);
        }
        let raw = digits(s);
        let bare = units
            .iter()
            .find_map(|u| raw.strip_suffix(*u))
            .unwrap_or(&raw);
        scaled(bare.trim(), places)
    };
    let r = field(rai, &["ไร่"], 0)
        .filter(|v| *v <= 2_500_000)
        .ok_or("กรอกไร่เป็นจำนวนเต็ม")?;
    let n = field(ngan, &["งาน"], 0)
        .filter(|v| *v < 4)
        .ok_or("กรอกงานตั้งแต่ 0 ถึง 3")?;
    let w = field(wah, &["ตารางวา", "ตร.ว.", "ตร. ว.", "ตรว"], 4)
        .filter(|v| *v < 1_000_000)
        .ok_or("ตารางวาต้องน้อยกว่า 100 ทศนิยมไม่เกิน 4 ตำแหน่ง")?;
    let total = (r * 4 + n) * 1_000_000 + w;
    if !(1..=10_000_000_000_000).contains(&total) {
        return Err("ตรวจสอบเนื้อที่อีกครั้ง");
    }
    Ok(Some(total as f64 / 10_000.0))
}

pub fn parts(wah: f64) -> (u64, u64, f64) {
    let total = (wah * 10_000.).round() as u64;
    (
        total / 4_000_000,
        total / 1_000_000 % 4,
        (total % 1_000_000) as f64 / 10_000.,
    )
}

pub fn label(wah: f64) -> String {
    let (r, n, w) = parts(wah);
    let mut items = vec![];
    if r > 0 {
        items.push(format!("{r} ไร่"));
    }
    if n > 0 {
        items.push(format!("{n} งาน"));
    }
    if w > 0. {
        items.push(format!("{w} ตร.ว."));
    }
    items.join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn sale_prices() {
        assert_eq!(price("๘.๕ ล้านบาท"), Some(8_500_000));
        assert_eq!(price("฿ 2,000,000.00"), Some(2_000_000));
        for bad in ["", "0", "1e6", "12,34", "1.1", "99999999999999999999"] {
            assert_eq!(price(bad), None);
        }
    }
    #[test]
    fn thai_area_roundtrip() {
        assert_eq!(land("๑", "๓", "๙๕"), Ok(Some(795.)));
        assert_eq!(land("9 ไร่", "2", "10 ตร.ว."), Ok(Some(3810.)));
        assert_eq!(label(3810.), "9 ไร่ 2 งาน 10 ตร.ว.");
        assert_eq!(land("", "", ""), Ok(None));
        assert_eq!(parts(799.9999), (1, 3, 99.9999));
        for bad in [
            ("1.5", "", ""),
            ("1", "4", ""),
            ("", "", "100"),
            ("", "", "0.00001"),
            ("0", "", ""),
        ] {
            assert!(land(bad.0, bad.1, bad.2).is_err());
        }
    }
}
