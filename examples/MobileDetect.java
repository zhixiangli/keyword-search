import com.zhixiangli.keywordsearch.KeywordSearch;

/**
 * Standalone example using {@link KeywordSearch} to match a fixed, outdated list of mobile
 * User-Agent substrings.
 *
 * <p>This class is kept outside the library JAR for illustration only and is not a maintained
 * device-detection database.
 *
 * @author lizhixiang
 */
public final class MobileDetect {

    private static final KeywordSearch KEYWORD_SEARCH = new KeywordSearch();

    static {
        final String[] mobileKeywords = new String[] {
            "android", "webos", "iphone", "ipad", "ipod", "pocket", "psp", "kindle",
            "avantgo", "blazer", "midori", "tablet", "palm", "maemo", "plucker", "phone",
            "blackberry", "symbian", "iemobile", "mobile", "zunewp7", "windows phone", "opera mini"
        };
        KEYWORD_SEARCH.addAll(mobileKeywords);
    }

    private MobileDetect() {}

    /**
     * Returns whether {@code userAgent} contains any substring from the sample mobile keyword list.
     *
     * @param userAgent HTTP User-Agent header value, or {@code null}.
     * @return {@code true} if a sample mobile substring matches; {@code false} otherwise.
     */
    public static boolean isMobile(final String userAgent) {
        return KEYWORD_SEARCH.contains(userAgent);
    }

    /** Runs a quick demonstration against desktop and tablet User-Agent strings. */
    public static void main(final String[] args) {
        final String desktop =
                "Mozilla/5.0 (Windows NT 6.1; rv:19.0) Gecko/20100101 Firefox/19.0";
        final String ipad =
                "Mozilla/5.0 (iPad; CPU OS 5_1_1 like Mac OS X) AppleWebKit/534.46 (KHTML, like Gecko) Mobile/9B206";
        System.out.println(isMobile(desktop));
        System.out.println(isMobile(ipad));
    }
}
