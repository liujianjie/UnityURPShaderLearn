using UnityEngine;
using UnityEngine.UI;

namespace HonorTackleReputation
{
    public class HonorTackleReputationTabItem : MonoBehaviour
    {
        public Button button;
        public GameObject selectedHighlight;
        public Text nameText;
        public Text reputationText;

        public void SetSelected(bool selected)
        {
            if (selectedHighlight != null)
            {
                selectedHighlight.SetActive(selected);
            }
        }

        public void SetReputation(int value)
        {
            if (reputationText != null)
            {
                reputationText.text = $"声望:<color=#F48114>{value}</color>";
            }
        }
    }
}
