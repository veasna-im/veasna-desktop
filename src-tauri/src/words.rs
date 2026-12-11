//! The 24 words, as the window shows and takes them.

/// Splits a phrase into its words for the backup screen.
pub fn split(phrase: &str) -> Vec<String> {
    phrase.split_whitespace().map(str::to_string).collect()
}

/// Tidies typed words: lower case, single spaces, numbers and punctuation from copied lists
/// ("1. apple 2. banana") left out.
pub fn normalise(typed: &str) -> String {
    typed
        .split(|c: char| c.is_whitespace() || c == ',' || c == ';')
        .map(|w| w.trim_matches(|c: char| !c.is_alphabetic()).to_lowercase())
        .filter(|w| !w.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn typed_words_are_tidied() {
        assert_eq!(normalise("1. Apple,  2.banana\n3) Cherry"), "apple banana cherry");
        assert_eq!(split(" a  b "), vec!["a", "b"]);
    }
}
