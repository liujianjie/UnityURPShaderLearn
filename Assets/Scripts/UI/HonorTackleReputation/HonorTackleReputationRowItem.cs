using UnityEngine;
using UnityEngine.UI;

namespace HonorTackleReputation
{
    public class HonorTackleReputationRowItem : MonoBehaviour
    {
        public Image bgImage;
        public Image qualityBgImage;
        public Text qualityNameText;
        public Text perLevelText;
        public Text perStarText;
        public Text totalLevelText;
        public Text reputationText;

        public void SetData(string qualityName, int perLevel, int perStar, int totalLevel, int reputation)
        {
            if (qualityNameText != null) qualityNameText.text = qualityName;
            if (perLevelText != null) perLevelText.text = perLevel.ToString();
            if (perStarText != null) perStarText.text = perStar.ToString();
            if (totalLevelText != null) totalLevelText.text = totalLevel.ToString();
            if (reputationText != null) reputationText.text = reputation.ToString();
        }
    }
}
